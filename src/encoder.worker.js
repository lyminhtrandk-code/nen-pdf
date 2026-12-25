import factory from '@jsquash/jpeg/codec/enc/mozjpeg_enc.js';
import wasmUrl from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url';
import { encodeJpeg } from './jpeg.js';

const ready = factory({ locateFile: () => wasmUrl });

async function work(port, job) {
  try {
    const r = encodeJpeg(await ready, job);
    port.postMessage({ ok: r }, [r.bytes.buffer]);
  } catch (e) {
    port.postMessage({ error: String(e.message || e) });
  }
}

self.onmessage = ({ data: { port } }) => { port.onmessage = ({ data }) => work(port, data); };
