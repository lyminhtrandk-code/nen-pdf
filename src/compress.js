// Lõi nén PDF: chỉ thay ảnh, giữ nguyên chữ, nét vẽ, liên kết, mục lục.
// Dùng chung cho Web Worker và dòng lệnh Node.

const name = (o) => (o.isName() ? o.asName() : '');

export function openPdf(mupdf, bytes, password) {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  if (doc.needsPassword() && !(password && doc.authenticatePassword(password))) {
    doc.destroy();
    const e = new Error(password ? 'Mật khẩu không đúng.' : 'File PDF có mật khẩu.');
    e.code = 'PASSWORD';
    throw e;
  }
  return doc;
}

/** Kích thước hiển thị lớn nhất (điểm, 1/72 inch) của ảnh, gộp theo rộng x cao điểm ảnh. */
function displayedSizes(mupdf, doc) {
  const sizes = new Map();
  const seen = (image, m) => {
    const key = `${image.getWidth()}x${image.getHeight()}`;
    const s = sizes.get(key) || [0, 0];
    sizes.set(key, [Math.max(s[0], Math.hypot(m[0], m[1])), Math.max(s[1], Math.hypot(m[2], m[3]))]);
  };
  const dev = new mupdf.Device({ fillImage: (i, m) => seen(i, m) });
  for (let p = 0; p < doc.countPages(); p++) {
    const page = doc.loadPage(p);
    try { page.run(dev, mupdf.Matrix.identity); } finally { page.destroy(); }
  }
  dev.close();
  return sizes;
}

function findImages(doc) {
  const list = [], masks = new Set();
  const total = doc.countObjects();
  for (let n = 1; n < total; n++) {
    const o = doc.newIndirect(n);
    try {
      if (!o.isStream() || name(o.get('Subtype')) !== 'Image') continue;
      for (const k of ['SMask', 'Mask']) {
        const m = o.get(k);
        if (m.isIndirect()) masks.add(m.asIndirect());
      }
      list.push(n);
    } catch { /* đối tượng hỏng: để nguyên */ }
  }
  return list.filter((n) => !masks.has(n));
}

/** Những loại ảnh mà đổi sang JPEG có thể làm sai hình thì bỏ qua. */
function canRecompress(o) {
  if (o.get('ImageMask').valueOf() === true) return false;
  if (o.get('BitsPerComponent').valueOf() === 1) return false;
  if (o.get('Mask').isArray()) return false;
  if (o.get('SMaskInData').isNumber() && o.get('SMaskInData').asNumber() > 0) return false;
  const sm = o.get('SMask');
  if (!sm.isNull() && !sm.get('Matte').isNull()) return false;
  return true;
}

function readPixels(mupdf, doc, o) {
  const image = doc.loadImage(o);
  let pix;
  try { pix = image.toPixmap(); } finally { image.destroy(); }
  try {
    let cs = pix.getColorSpace();
    let converted = false;
    if (!cs || cs.isLab() || cs.isDeviceN()) return null;
    if (!cs.isGray() && !cs.isRGB()) {
      const rgb = pix.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, false);
      pix.destroy();
      pix = rgb;
      cs = pix.getColorSpace();
      converted = true;
    }
    const w = pix.getWidth(), h = pix.getHeight(), n = pix.getNumberOfComponents(), stride = pix.getStride();
    const s = pix.getPixels(), gray = cs.isGray();
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0, d = 0; y < h; y++) for (let x = 0, p = y * stride; x < w; x++, p += n, d += 4) {
      data[d] = s[p];
      data[d + 1] = gray ? s[p] : s[p + 1];
      data[d + 2] = gray ? s[p] : s[p + 2];
      data[d + 3] = 255;
    }
    return { data, w, h, gray, converted };
  } finally { pix.destroy(); }
}

/** Giữ hồ sơ màu gốc (ICC, CalRGB) khi số kênh không đổi. */
function newColorSpace(doc, o, comps, src) {
  const device = doc.newName(comps === 1 ? 'DeviceGray' : 'DeviceRGB');
  if (src.converted || src.gray !== (comps === 1)) return device;
  let cs = o.get('ColorSpace');
  if (cs.isArray() && name(cs.get(0)) === 'Indexed') cs = cs.get(1);
  return cs.isNull() ? device : cs;
}

function cleanUp(doc) {
  for (let p = 0; p < doc.countPages(); p++) {
    const page = doc.findPage(p);
    page.delete('Thumb');
    page.delete('PieceInfo');
  }
}

/** So từng trang của bản nén với bản gốc: chữ phải trùng khớp, hình phải gần giống. */
export function verify(mupdf, a, b) {
  const pages = a.countPages();
  if (pages !== b.countPages()) return { ok: false, reason: 'Số trang bị thay đổi.' };
  for (let p = 0; p < pages; p++) {
    const look = (doc) => {
      const page = doc.loadPage(p);
      const [x0, y0, x1, y1] = page.getBounds();
      const z = Math.min(1, 220 / Math.max(x1 - x0, y1 - y0));
      const pix = page.toPixmap(mupdf.Matrix.scale(z, z), mupdf.ColorSpace.DeviceRGB, false);
      const st = page.toStructuredText();
      const r = { text: st.asText(), px: pix.getPixels().slice() };
      st.destroy(); pix.destroy(); page.destroy();
      return r;
    };
    const s = look(a), t = look(b);
    if (s.text !== t.text) return { ok: false, reason: `Chữ ở trang ${p + 1} bị thay đổi.` };
    if (s.px.length !== t.px.length) return { ok: false, reason: `Khổ trang ${p + 1} bị thay đổi.` };
    let sum = 0;
    for (let i = 0; i < s.px.length; i++) sum += Math.abs(s.px[i] - t.px[i]);
    if (sum / s.px.length > 10) return { ok: false, reason: `Hình ở trang ${p + 1} lệch nhiều so với bản gốc.` };
  }
  return { ok: true, pages };
}

/**
 * @param encode (job) => Promise<{bytes,w,h,comps}>  hàm mã hóa JPEG, có thể chạy song song
 */
export async function compressPdf(mupdf, input, { preset, password, encode, parallel = 1, onProgress = () => {} }) {
  const doc = openPdf(mupdf, input, password);
  const stats = { pages: doc.countPages(), images: 0, replaced: 0, failed: 0, signed: false };
  try {
    const form = doc.getTrailer().get('Root', 'AcroForm');
    stats.signed = !form.isNull() && !!((form.get('SigFlags').valueOf() || 0) & 1);
    if (!preset.lossless) {
      onProgress('Đang đọc cấu trúc file', 0);
      const sizes = displayedSizes(mupdf, doc);
      const list = findImages(doc);
      stats.images = list.length;
      let done = 0, lastError;
      const running = new Set();
      const handle = async (n) => {
        const o = doc.newIndirect(n);
        if (!canRecompress(o)) return;
        const raw = o.readRawStream();
        const oldSize = raw.getLength();
        raw.destroy();
        if (oldSize < 1500) return;
        const src = readPixels(mupdf, doc, o);
        if (!src) return;
        const { data, w, h } = src;
        const shown = sizes.get(`${w}x${h}`);
        let k = 1;
        if (shown && shown[0] > 0 && shown[1] > 0) {
          k = Math.min(1, Math.max((shown[0] / 72) * preset.dpi / w, (shown[1] / 72) * preset.dpi / h));
          if (k > 0.85) k = 1; // giảm quá ít thì chỉ làm mờ chữ, không đáng
        }
        const nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k));
        const jpg = await encode({ data, w, h, nw, nh, preset });
        if (jpg.bytes.length > oldSize * 0.92) return; // ảnh gốc đã nhỏ: giữ nguyên
        const cs = newColorSpace(doc, o, jpg.comps, src);
        o.writeRawStream(jpg.bytes);
        o.put('Filter', doc.newName('DCTDecode'));
        o.put('ColorSpace', cs);
        o.put('BitsPerComponent', 8);
        o.put('Width', jpg.w);
        o.put('Height', jpg.h);
        o.delete('DecodeParms');
        o.delete('Decode');
        stats.replaced++;
      };
      for (const n of list) {
        const job = handle(n)
          .catch((e) => { stats.failed++; lastError = e; console.warn(`Giữ nguyên ảnh ${n}:`, e.message || e); })
          .finally(() => { running.delete(job); done++; onProgress(`Đang nén ảnh ${done}/${list.length}`, 0.85 * done / list.length); });
        running.add(job);
        if (running.size >= parallel) await Promise.race(running);
      }
      await Promise.all(running);
      if (stats.failed && stats.failed === list.length) throw new Error(`Không nén được ảnh nào (${lastError.message || lastError}).`);
    }
    onProgress('Đang ghi file', 0.87);
    cleanUp(doc);
    const buf = doc.saveToBuffer('garbage=deduplicate,compress=yes,objstms=yes,compression-effort=100');
    const output = buf.asUint8Array().slice();
    buf.destroy();

    onProgress('Đang đối chiếu với bản gốc', 0.92);
    if (output.length >= input.length) return { output: input, stats, unchanged: true };
    const a = openPdf(mupdf, input, password), b = openPdf(mupdf, output, password);
    const check = verify(mupdf, a, b);
    a.destroy(); b.destroy();
    if (!check.ok) throw new Error(`Bản nén không khớp bản gốc nên đã bị hủy. ${check.reason}`);
    onProgress('Xong', 1);
    return { output, stats, unchanged: false };
  } finally { doc.destroy(); }
}
