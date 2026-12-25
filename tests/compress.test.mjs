import test from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { compressPdf, openPdf, verify } from '../src/compress.js';
import { downscale, isGray } from '../src/jpeg.js';
import { PRESETS } from '../src/presets.js';
import { nodeEncoder } from './encoder.mjs';

const encode = await nodeEncoder();
const W = 600, H = 800;

// Ảnh có nhiễu để JPEG luôn nhỏ hơn dữ liệu thô; n = số kênh màu
function noisy(n, f) {
  const b = new Uint8Array(W * H * n);
  let r = 7;
  for (let i = 0; i < W * H; i++) for (let c = 0; c < n; c++) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    b[i * n + c] = Math.max(0, Math.min(255, f(i % W, (i / W) | 0, c) + ((r >> 16) % 9) - 4));
  }
  return b;
}
const gradient = (x, y, c) => (c === 0 ? x / 3 : c === 1 ? y / 4 : 120);

/** PDF một trang: một ảnh phủ kín và một dòng chữ. */
function makePdf(bytes, dict, extra = () => ({}), save = '') {
  const doc = new mupdf.PDFDocument();
  const image = doc.addRawStream(bytes, { Type: doc.newName('XObject'), Subtype: doc.newName('Image'), Width: W, Height: H, BitsPerComponent: 8, ...dict(doc), ...extra(doc) });
  const font = doc.addSimpleFont(new mupdf.Font('Helvetica'));
  const res = doc.addObject({ XObject: { Im: image }, Font: { F: font } });
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, 'q 595 0 0 842 0 0 cm /Im Do Q BT /F 24 Tf 50 700 Td (Noi dung giu nguyen) Tj ET'));
  const out = doc.saveToBuffer(save).asUint8Array().slice();
  doc.destroy();
  return out;
}
const imageOf = (bytes, password) => {
  const doc = openPdf(mupdf, bytes, password);
  return doc.findPage(0).get('Resources', 'XObject', 'Im');
};
const run = (pdf, level = 'text', more = {}) => compressPdf(mupdf, pdf, { preset: PRESETS[level], encode, parallel: 3, ...more });
const cs = (n) => (d) => ({ ColorSpace: d.newName(n) });

for (const [label, n, space, want] of [['RGB', 3, 'DeviceRGB', 'DeviceRGB'], ['xám', 1, 'DeviceGray', 'DeviceGray'], ['CMYK', 4, 'DeviceCMYK', 'DeviceRGB']]) {
  test(`nén ảnh ${label}, giữ chữ và hình`, async () => {
    const pdf = makePdf(noisy(n, n === 4 ? (x, y, c) => (c === 3 ? 10 : gradient(x, y, c)) : gradient), cs(space));
    const r = await run(pdf);
    assert.equal(r.stats.replaced, 1);
    assert.ok(r.output.length < pdf.length / 5);
    const im = imageOf(r.output);
    assert.equal(im.get('Filter').asName(), 'DCTDecode');
    assert.equal(im.get('ColorSpace').asName(), want);
    assert.ok(verify(mupdf, openPdf(mupdf, pdf), openPdf(mupdf, r.output)).ok);
  });
}

test('ảnh RGB nhưng toàn màu xám được chuyển sang một kênh', async () => {
  const b = noisy(3, (x) => x / 3);
  for (let i = 0; i < b.length; i += 3) b[i + 1] = b[i + 2] = b[i];
  assert.equal(imageOf((await run(makePdf(b, cs('DeviceRGB')))).output).get('ColorSpace').asName(), 'DeviceGray');
});

test('một chấm màu nhỏ vẫn giữ ảnh màu', () => {
  const px = new Uint8ClampedArray(400).fill(200);
  assert.ok(isGray(px));
  px[40] = 255; px[41] = 0;
  assert.ok(!isGray(px));
});

test('không đụng tới ảnh có màu trong suốt theo khóa', async () => {
  const r = await run(makePdf(noisy(3, gradient), cs('DeviceRGB'), () => ({ Mask: [0, 5, 0, 5, 0, 5] })));
  assert.equal(r.stats.replaced, 0);
});

test('giữ nguyên lớp trong suốt SMask', async () => {
  const mask = (d) => ({ SMask: d.addRawStream(noisy(1, (x) => x / 3), { Type: d.newName('XObject'), Subtype: d.newName('Image'), Width: W, Height: H, BitsPerComponent: 8, ColorSpace: d.newName('DeviceGray') }) });
  const r = await run(makePdf(noisy(3, gradient), cs('DeviceRGB'), mask));
  assert.equal(r.stats.replaced, 1);
  assert.equal(imageOf(r.output).get('SMask', 'Width').asNumber(), W);
  assert.notEqual(String(imageOf(r.output).get('SMask', 'Filter')), '/DCTDecode');
});

test('mức giữ nguyên ảnh không đổi điểm ảnh', async () => {
  const raw = noisy(3, gradient);
  const r = await run(makePdf(raw, cs('DeviceRGB')), 'lossless');
  assert.deepEqual(imageOf(r.output).readStream().asUint8Array().slice(), raw);
});

test('nén lại file đã nén không làm file to hơn', async () => {
  const one = await run(makePdf(noisy(3, gradient), cs('DeviceRGB')));
  const two = await run(one.output);
  assert.ok(two.output.length <= one.output.length);
});

test('file có mật khẩu: báo lỗi khi thiếu, nén được khi đúng', async () => {
  const pdf = makePdf(noisy(3, gradient), cs('DeviceRGB'), undefined, 'encrypt=aes-256,user-password=thu,owner-password=thu');
  await assert.rejects(run(pdf), { code: 'PASSWORD' });
  await assert.rejects(run(pdf, 'text', { password: 'sai' }), { code: 'PASSWORD' });
  const r = await run(pdf, 'text', { password: 'thu' });
  assert.equal(r.stats.replaced, 1);
  assert.throws(() => openPdf(mupdf, r.output), { code: 'PASSWORD' });
});

test('đối chiếu phát hiện được trang bị sai', () => {
  const a = makePdf(noisy(3, gradient), cs('DeviceRGB')), b = makePdf(noisy(3, () => 250), cs('DeviceRGB'));
  assert.ok(!verify(mupdf, openPdf(mupdf, a), openPdf(mupdf, b)).ok);
});

test('thu nhỏ giữ đúng độ sáng trung bình', () => {
  const px = new Uint8ClampedArray(100 * 100 * 4);
  for (let i = 0; i < 1e4; i++) px.fill(i % 2 ? 200 : 100, i * 4, i * 4 + 4);
  assert.ok(Math.abs(downscale(px, 100, 100, 50, 50)[0] - 150) <= 1);
});

test('bộ mã hóa hỏng thì báo lỗi chứ không trả file chưa nén', async () => {
  const pdf = makePdf(noisy(3, gradient), cs('DeviceRGB'));
  await assert.rejects(run(pdf, 'text', { encode: async () => { throw new Error('hỏng'); } }), /Không nén được ảnh nào/);
});
