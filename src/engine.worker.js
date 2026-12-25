import * as mupdf from 'mupdf';
import { compressPdf, openPdf } from './compress.js';
import { PRESETS } from './presets.js';

// Các luồng mã hóa JPEG do trang chính tạo (có trình duyệt không cho worker tạo worker con),
// mỗi luồng nối với đây bằng một MessagePort và làm từng ảnh một.
const idle = [], waiting = [];
let size = 0;

function addEncoder(port) {
  size++;
  idle.push(port);
  next();
}
function next() {
  while (waiting.length && idle.length) {
    const port = idle.pop(), { job, resolve, reject } = waiting.shift();
    port.onmessage = ({ data }) => {
      idle.push(port);
      data.ok ? resolve(data.ok) : reject(new Error(data.error));
      next();
    };
    port.postMessage(job, [job.data.buffer]);
  }
}
const encode = (job) => new Promise((resolve, reject) => { waiting.push({ job, resolve, reject }); next(); });

const view = { id: null, docs: [] };
function closeView() { view.docs.forEach((d) => d.destroy()); view.docs = []; view.id = null; }

const actions = {
  async compress({ bytes, level, password }, id) {
    const r = await compressPdf(mupdf, bytes, {
      preset: PRESETS[level], password, encode, parallel: size + 1,
      onProgress: (text, value) => self.postMessage({ id, progress: { text, value } }),
    });
    return { output: r.output, stats: r.stats, unchanged: r.unchanged };
  },
  openView({ before, after, password }) {
    closeView();
    view.docs.push(openPdf(mupdf, before, password));
    view.docs.push(openPdf(mupdf, after, password));
    return { pages: view.docs[0].countPages() };
  },
  render({ page, width }) {
    return view.docs.map((doc) => {
      const p = doc.loadPage(page), [x0, , x1] = p.getBounds(), z = width / (x1 - x0);
      const pix = p.toPixmap(mupdf.Matrix.scale(z, z), mupdf.ColorSpace.DeviceRGB, false);
      const png = pix.asPNG().slice();
      pix.destroy(); p.destroy();
      return png;
    });
  },
  closeView() { closeView(); },
};

// Xử lý lần lượt để hai lệnh không cùng dùng bộ nhớ MuPDF
let queue = Promise.resolve();
self.onmessage = ({ data: { id, action, args, port } }) => {
  if (port) return addEncoder(port);
  queue = queue.then(async () => {
    try { self.postMessage({ id, result: await actions[action](args, id) }); }
    catch (e) { self.postMessage({ id, error: { message: String(e.message || e), code: e.code } }); }
  });
};

// MuPDF nạp bất đồng bộ nên thông điệp gửi trước lúc này sẽ bị mất: báo cho trang chính biết khi đã sẵn sàng.
self.postMessage({ ready: true });
