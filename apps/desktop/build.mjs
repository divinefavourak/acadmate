/** Puts everything the app needs in dist/. Build apps/ui first. */
import { cpSync, existsSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

const env = process.env;
// The live service. A build for testing can point somewhere else.
const api = env.ACADMATE_API || 'https://api.acadmate.com.ng/api';
const key = env.ACADMATE_LICENCE_PUBLIC_KEY || 'MCowBQYDK2VwAyEAhzPolpyb3d19hS59c5FNPo8jNX1gb2Jh/MeAS9V6buQ=';
const releases = env.ACADMATE_RELEASES || 'https://acadmate.com.ng/app/windows.txt';
// Made by "node release.mjs key". This is the public half, so it is not a secret.
const releaseKey = env.ACADMATE_RELEASE_PUBLIC_KEY || 'MCowBQYDK2VwAyEAk3E7aABr89zKA6fgUM4rzLbgsLsg9Bj0TrTop74IC0E=';

if (!existsSync('../ui/dist/index.html')) throw new Error('Run "npm run build" in apps/ui first.');
rmSync('dist', { recursive: true, force: true });
const common = { bundle: true, minify: true, legalComments: 'none', logLevel: 'info' };
await build({
  ...common, entryPoints: ['app/main.ts'], outfile: 'dist/main.mjs', platform: 'node', format: 'esm', target: 'node24', external: ['electron'],
  define: { __API__: JSON.stringify(api), __LICENCE_KEY__: JSON.stringify(key), __RELEASES__: JSON.stringify(releases), __RELEASE_KEY__: JSON.stringify(releaseKey) },
});
await build({ ...common, entryPoints: ['app/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: ['app/start.ts'], outfile: 'dist/start.js', platform: 'browser', format: 'iife' });
cpSync('app/start.html', 'dist/start.html');
cpSync('../ui/public/mark.svg', 'dist/mark.svg');
for (const [weight, name] of [['400', 'outfit'], ['600', 'outfit-600']]) cpSync(`../ui/node_modules/@fontsource/outfit/files/outfit-latin-${weight}-normal.woff2`, `dist/${name}.woff2`);
cpSync('../ui/dist', 'dist/ui', { recursive: true });
