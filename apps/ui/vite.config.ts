import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));

export default defineConfig({
  plugins: [react()],
  // MathText comes from the website. It must use this folder's React, not the website's.
  resolve: { alias: { '@': root }, dedupe: ['react', 'react-dom', 'react-katex', 'katex'] },
  // Otherwise it finds the website's Tailwind settings in the folders above.
  css: { postcss: { plugins: [] } },
  // Chrome 109 is the last one that runs on Windows 7. Fonts stay as files for the strict content policy.
  build: { target: 'chrome87', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  server: { proxy: { '/api': 'http://127.0.0.1:4700' } },
});
