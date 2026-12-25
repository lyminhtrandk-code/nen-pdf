import fs from 'node:fs';
import factory from '@jsquash/jpeg/codec/enc/mozjpeg_enc.js';
import { encodeJpeg } from '../src/jpeg.js';

export async function nodeEncoder() {
  const file = new URL('../node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm', import.meta.url);
  const moz = await factory({ wasmBinary: fs.readFileSync(file) });
  return async (job) => encodeJpeg(moz, job);
}
