import { PRESETS } from './presets.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const mb = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(2).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;

// --- Liên lạc với luồng nén ---
const engine = new Worker(new URL('./engine.worker.js', import.meta.url), { type: 'module' });
const calls = new Map();
let lastId = 0;
let engineReady;
const ready = new Promise((resolve) => { engineReady = resolve; });
engine.onmessage = ({ data }) => {
  if (data.ready) return engineReady();
  const c = calls.get(data.id);
  if (!c) return;
  if (data.progress) return c.onProgress?.(data.progress);
  calls.delete(data.id);
  data.error ? c.reject(Object.assign(new Error(data.error.message), { code: data.error.code })) : c.resolve(data.result);
};
function engineFailed() {
  for (const c of calls.values()) c.reject(new Error('Bộ nén gặp lỗi. Hãy tải lại trang, và dùng Chrome, Edge, Firefox hoặc Safari bản mới.'));
  calls.clear();
}
engine.onerror = engineFailed;

// Mỗi luồng mã hóa một ảnh, chừa lại hai nhân để máy không bị đơ
const threads = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 2));
for (let i = 0; i < threads; i++) {
  const encoder = new Worker(new URL('./encoder.worker.js', import.meta.url), { type: 'module' });
  const { port1, port2 } = new MessageChannel();
  encoder.onerror = engineFailed;
  encoder.postMessage({ port: port1 }, [port1]);
  ready.then(() => engine.postMessage({ port: port2 }, [port2]));
}

const call = (action, args, onProgress) => new Promise((resolve, reject) => {
  const id = ++lastId;
  calls.set(id, { resolve, reject, onProgress });
  ready.then(() => engine.postMessage({ id, action, args }));
});

// --- Mức nén ---
for (const [key, p] of Object.entries(PRESETS)) {
  $('levels').append(el('label', { className: 'level' },
    el('input', { type: 'radio', name: 'level', value: key, checked: key === 'text' }),
    el('b', { textContent: p.name }), el('span', { textContent: p.note })));
}
const level = () => document.querySelector('[name=level]:checked').value;

// --- Danh sách file ---
function addFile(file) {
  const status = el('div', { className: 'status', textContent: `${mb(file.size)}, đang chuẩn bị` });
  const bar = el('progress', { max: 1, value: 0 });
  bar.setAttribute('aria-label', 'Tiến độ nén');
  const actions = el('div', { className: 'actions' });
  $('files').prepend(el('li', {}, el('div', { className: 'name', textContent: file.name }), status, bar, actions));
  let url, password;

  async function run() {
    const chosen = level();
    status.className = 'status';
    actions.replaceChildren();
    bar.hidden = false;
    bar.value = 0;
    if (url) URL.revokeObjectURL(url);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const r = await call('compress', { bytes, level: chosen, password }, (p) => { status.textContent = p.text; bar.value = p.value; });
      const again = el('button', { type: 'button', textContent: 'Nén lại theo mức đang chọn', onclick: run });
      if (r.unchanged) {
        status.textContent = `${mb(file.size)}. File này đã gọn sẵn, mức "${PRESETS[chosen].name}" không làm nhỏ thêm được.`;
        actions.append(again);
        return;
      }
      const cut = (100 - (100 * r.output.length) / file.size).toFixed(1).replace('.', ',');
      status.replaceChildren(`${mb(file.size)} → `, el('b', { textContent: mb(r.output.length) }), `, giảm ${cut}% (${PRESETS[chosen].name}). Đã đối chiếu ${r.stats.pages} trang với bản gốc.`);
      if (r.stats.failed) status.append(` Có ${r.stats.failed} ảnh không nén được nên giữ nguyên.`);
      if (r.stats.signed) status.append(' Lưu ý: file có chữ ký số, sau khi nén chữ ký sẽ không còn hợp lệ.');
      url = URL.createObjectURL(new Blob([r.output], { type: 'application/pdf' }));
      actions.append(
        el('a', { className: 'btn', href: url, download: file.name.replace(/\.pdf$/i, '') + '-nen.pdf', textContent: 'Tải về' }),
        el('button', { type: 'button', textContent: 'So sánh với bản gốc', onclick: () => openCompare(bytes, r.output, password) }),
        again);
    } catch (e) {
      status.className = 'status bad';
      status.textContent = e.code === 'PASSWORD' ? `${e.message} Nhập mật khẩu để nén.` : `Không nén được: ${e.message}`;
      if (e.code === 'PASSWORD') {
        const box = el('input', { type: 'password', placeholder: 'Mật khẩu của file', autocomplete: 'off' });
        box.setAttribute('aria-label', 'Mật khẩu của file PDF');
        const go = () => { password = box.value; run(); };
        box.onkeydown = (k) => { if (k.key === 'Enter') go(); };
        actions.append(box, el('button', { type: 'button', textContent: 'Mở và nén', onclick: go }));
      } else {
        actions.append(el('button', { type: 'button', textContent: 'Thử lại', onclick: run }));
      }
    } finally { bar.hidden = true; }
  }
  run();
}

function addAll(list) {
  for (const f of list) if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) addFile(f);
}
$('pick').onchange = (e) => { addAll(e.target.files); e.target.value = ''; };
addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', (e) => { e.preventDefault(); $('drop').classList.remove('over'); addAll(e.dataTransfer.files); });

// --- So sánh trước và sau ---
const cmp = { page: 0, pages: 0, busy: false };
async function openCompare(before, after, password) {
  $('compare').showModal();
  $('page').textContent = 'Đang mở…';
  cmp.pages = (await call('openView', { before, after, password })).pages;
  showPage(0);
}
async function showPage(n) {
  cmp.page = n;
  $('page').textContent = `Trang ${n + 1}/${cmp.pages}`;
  $('prev').disabled = n === 0;
  $('next').disabled = n === cmp.pages - 1;
  $('sheet').classList.add('loading');
  if (cmp.busy) return; // đang vẽ trang khác: vòng lặp dưới sẽ vẽ tiếp trang mới nhất
  cmp.busy = true;
  try {
    let drawn;
    do {
      drawn = cmp.page;
      const width = Math.min(2000, Math.round($('sheet').clientWidth * devicePixelRatio));
      const pngs = await call('render', { page: drawn, width });
      if (!$('compare').open || !pngs.length) return;
      ['before', 'after'].forEach((id, i) => {
        URL.revokeObjectURL($(id).src);
        $(id).src = URL.createObjectURL(new Blob([pngs[i]], { type: 'image/png' }));
      });
    } while (drawn !== cmp.page);
    $('sheet').classList.remove('loading');
  } finally { cmp.busy = false; }
}
$('prev').onclick = () => showPage(cmp.page - 1);
$('next').onclick = () => showPage(cmp.page + 1);
$('split').oninput = (e) => $('sheet').style.setProperty('--at', `${e.target.value}%`);
$('close').onclick = () => $('compare').close();
$('compare').onclose = () => { for (const id of ['before', 'after']) $(id).removeAttribute('src'); call('closeView', {}); };
