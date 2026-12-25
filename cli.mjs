// Dùng: npm run nen -- vao.pdf ra.pdf [min|text|sharp|lossless]
import fs from 'node:fs';
import * as mupdf from 'mupdf';
import { compressPdf } from './src/compress.js';
import { PRESETS } from './src/presets.js';
import { nodeEncoder } from './tests/encoder.mjs';

const [, , src, dst, level = 'text'] = process.argv;
if (!src || !dst || !PRESETS[level]) {
  console.error('Dùng: npm run nen -- vao.pdf ra.pdf [min|text|sharp|lossless]');
  process.exit(1);
}
const input = new Uint8Array(fs.readFileSync(src));
const t = Date.now();
const r = await compressPdf(mupdf, input, { preset: PRESETS[level], encode: await nodeEncoder() });
fs.writeFileSync(dst, r.output);
const mb = (n) => (n / 1e6).toFixed(2) + ' MB';
console.log(`${level}: ${mb(input.length)} -> ${mb(r.output.length)} (giảm ${(100 - 100 * r.output.length / input.length).toFixed(1)}%), thay ${r.stats.replaced}/${r.stats.images} ảnh, ${((Date.now() - t) / 1000).toFixed(1)} giây`);
