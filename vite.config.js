import { defineConfig } from 'vite';

export default defineConfig({
  // MuPDF dùng top-level await và tự nạp file .wasm nằm cạnh nó
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['mupdf', '@jsquash/jpeg'] },
});
