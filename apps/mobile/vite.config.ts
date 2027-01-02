import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
// The live service. A build for testing can point somewhere else.
const api = process.env.ACADMATE_API || 'https://api.acadmate.com.ng/api';
const key = process.env.ACADMATE_LICENCE_PUBLIC_KEY || 'MCowBQYDK2VwAyEAhzPolpyb3d19hS59c5FNPo8jNX1gb2Jh/MeAS9V6buQ=';

let out = 'dist';
export default defineConfig({
  plugins: [react(), {
    name: 'phone',
    configResolved: (config) => { out = config.build.outDir; },
    // The logo is with the shared screens. On a phone, Android asks the website. Only a test in a browser needs this.
    closeBundle: () => cpSync('../ui/public', out, { recursive: true }),
    transformIndexHtml: (html) => html.replace(' %CONNECT%', process.env.ACADMATE_API ? ` ${new URL(api).origin}` : ''),
  }],
  // The screens come from apps/ui and MathText from the website. All must use one React.
  resolve: { alias: { '@': root }, dedupe: ['react', 'react-dom', 'react-katex', 'katex'] },
  css: { postcss: { plugins: [] } },
  define: { __API__: JSON.stringify(api), __LICENCE_KEY__: JSON.stringify(key) },
  // capacitor.config.json has the same number.
  build: { target: 'chrome87', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
});
