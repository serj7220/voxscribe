import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // Same origin in dev as in production: the SPA calls `/api/*`, Vite forwards it to the API.
    proxy: { '/api': 'http://localhost:3000' },
  },
  // ffmpeg.wasm starts its worker with `new URL('./worker.js', import.meta.url)`; pre-bundling
  // would move the module away from that file, so the dev server must serve it as is.
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg'] },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    unstubGlobals: true,
    unstubEnvs: true,
    // Vitest blanks CSS by default; the token contrast test reads `index.css?raw`.
    css: { include: [/src\/index\.css/] },
  },
});
