/**
 * Signs a new version, so installed apps know it is ours.
 *
 *   node release.mjs key  --key FILE                       once: makes the signing key and prints its public half
 *   node release.mjs sign --key FILE --installer FILE --url URL --notes "What is new" [--out FILE]
 *
 * The notice goes to public/app/windows.txt, and apps see it once the website has it.
 * Upload the installer to the address first. Never commit or share the key.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { newerVersion, readRelease } from '../core/src/licence.ts';

const { values: o, positionals: [what] } = parseArgs({
  allowPositionals: true,
  options: { key: { type: 'string' }, installer: { type: 'string' }, url: { type: 'string' }, notes: { type: 'string' }, out: { type: 'string', default: fileURLToPath(new URL('../../public/app/windows.txt', import.meta.url)) } },
});
const need = (name) => o[name] || stop(`Add --${name}.`);
function stop(text) { console.error(text); process.exit(1); }
const publicOf = (key) => createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64');

if (what === 'key') {
  const file = resolve(need('key'));
  if (existsSync(file)) stop(`${file} already exists. Apps already installed trust that key, so it is not replaced.`);
  const { privateKey } = generateKeyPairSync('ed25519');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'), { mode: 0o600, flag: 'wx' });
  console.log(`Saved in ${file}. Put this public half in build.mjs:\n${publicOf(privateKey)}`);
} else if (what === 'sign') {
  const key = createPrivateKey({ key: Buffer.from(readFileSync(need('key'), 'utf8').trim(), 'base64'), format: 'der', type: 'pkcs8' });
  const version = basename(need('installer')).match(/^Acadmate-Setup-(\d+\.\d+\.\d+)\.exe$/)?.[1] ?? stop('The installer should be called Acadmate-Setup-1.2.3.exe.');
  if (!/^https?:\/\//.test(need('url'))) stop('--url should start with https://');
  const before = existsSync(o.out) ? await readRelease(readFileSync(o.out, 'utf8'), publicOf(key)) : null;
  // Installed apps ignore anything that isn't newer than what they have.
  if (before && !newerVersion(version, before.version)) stop(`${before.version} is already out. Raise the version in package.json and build again.`);
  const data = readFileSync(o.installer);
  const release = { version, url: o.url, size: data.length, sha256: createHash('sha256').update(data).digest('hex'), notes: need('notes') };
  const body = `ACR1.${Buffer.from(JSON.stringify(release)).toString('base64url')}`;
  mkdirSync(dirname(resolve(o.out)), { recursive: true });
  writeFileSync(o.out, `${body}.${sign(null, Buffer.from(body), key).toString('base64url')}\n`);
  console.log(`Signed ${version} for ${o.url} in ${o.out}`);
} else stop('Say "key" or "sign".');
