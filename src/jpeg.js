// Chuẩn bị điểm ảnh và mã hóa JPEG bằng mozjpeg. Dùng chung cho trình duyệt và Node.

/** Thu nhỏ bằng trung bình diện tích, giữ nét chữ tốt hơn lấy mẫu điểm. */
export function downscale(src, w, h, nw, nh) {
  const tmp = new Float32Array(nw * h * 3);
  const spans = (n, m) => Array.from({ length: m }, (_, i) => {
    const a = (i * n) / m, b = ((i + 1) * n) / m, list = [];
    for (let k = Math.floor(a); k < Math.min(n, Math.ceil(b)); k++) {
      const weight = (Math.min(b, k + 1) - Math.max(a, k)) / (b - a);
      if (weight > 0) list.push(k, weight);
    }
    return list;
  });
  const sx = spans(w, nw), sy = spans(h, nh);
  for (let y = 0; y < h; y++) for (let x = 0; x < nw; x++) {
    let r = 0, g = 0, b = 0;
    const s = sx[x];
    for (let i = 0; i < s.length; i += 2) {
      const p = (y * w + s[i]) * 4, k = s[i + 1];
      r += src[p] * k; g += src[p + 1] * k; b += src[p + 2] * k;
    }
    const o = (y * nw + x) * 3;
    tmp[o] = r; tmp[o + 1] = g; tmp[o + 2] = b;
  }
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    let r = 0, g = 0, b = 0;
    const s = sy[y];
    for (let i = 0; i < s.length; i += 2) {
      const p = (s[i] * nw + x) * 3, k = s[i + 1];
      r += tmp[p] * k; g += tmp[p + 1] * k; b += tmp[p + 2] * k;
    }
    const o = (y * nw + x) * 4;
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
  }
  return out;
}

/** Chỉ coi là ảnh xám khi MỌI điểm ảnh đều gần như không màu, để không mất nét bút đỏ nhỏ. */
export function isGray(px) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 12) return false;
  }
  return true;
}

export function encodeJpeg(moz, { data, w, h, nw, nh, preset }) {
  let px = data;
  if (nw !== w || nh !== h) px = downscale(data, w, h, nw, nh);
  const gray = isGray(px);
  const out = moz.encode(px, nw, nh, {
    quality: preset.q,
    chroma_quality: preset.cq,
    chroma_subsample: preset.sub,
    separate_chroma_quality: true,
    auto_subsample: false,
    color_space: gray ? 1 : 3,
    quant_table: 2,
    baseline: false,
    arithmetic: false,
    progressive: true,
    optimize_coding: true,
    smoothing: 0,
    trellis_multipass: true,
    trellis_opt_zero: true,
    trellis_opt_table: true,
    trellis_loops: 1,
  });
  if (!out) throw new Error('mozjpeg không mã hóa được ảnh');
  return { bytes: new Uint8Array(out), w: nw, h: nh, comps: jpegComponents(out) };
}

/** Đọc số kênh màu từ đầu file JPEG để ghi đúng ColorSpace vào PDF. */
export function jpegComponents(b) {
  let i = 2;
  while (i < b.length - 9) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xc2) return b[i + 9];
    i += 2 + (b[i + 2] << 8) + b[i + 3];
  }
  throw new Error('JPEG hỏng');
}
