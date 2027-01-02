/** A pretend website with made-up questions, for trying the app. Run: node check/website.ts FOLDER */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { loadPrivateKey, newKeyPair, signPass } from '../../../acadmate-api/src/modules/licences/licence-file.ts';
import { sealPack } from '../../../acadmate-api/src/modules/packs/pack-file.ts';

const DAY = 24 * 60 * 60_000;
const keys = newKeyPair();
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const packs = (['Use of English', 'Mathematics', 'Physics', 'Chemistry'] as const).map((name, s) => {
  const id = ['eng', 'mth', 'phy', 'chm'][s];
  const question = (i: number, prose = '') => ({
    id: `${id}-${prose}${i}`, text: `${name}: what is $${i + 1} + ${s + 1}$?`, image: i % 9 === 0 ? 'pic' : null, year: 2020 + (i % 5), school: null, examType: 'JAMB', difficulty: 'MEDIUM',
    topicId: prose ? null : `${id}-${i % 2}`, proseTextId: prose || null, explanation: `Count on from ${i + 1}.`,
    options: ['A', 'B', 'C', 'D'].map((label, n) => ({ id: `${id}-${prose}${i}-${label}`, label, text: n === 1 ? `${i + s + 2}` : `${i + s + 3 + n}`, isCorrect: n === 1 })),
  });
  const contents = {
    format: 1, subject: { id, code: id.toUpperCase(), name }, prose: [], images: { pic: { type: 'image/png', base64: PNG } },
    topics: [{ id: `${id}-0`, name: `${name} one` }, { id: `${id}-1`, name: `${name} two` }],
    questions: [...Array.from({ length: 60 }, (_, i) => question(i)), ...(s ? [] : Array.from({ length: 12 }, (_, i) => question(i, 'novel')))],
  };
  return { id: `${id}-1`, subject: contents.subject, version: 1, questions: contents.questions.length, ...sealPack(contents as never) };
});
let linked = false;

writeFileSync(`${process.argv[2]}/key.txt`, keys.publicKey.replace(/-----[^-]+-----|\s/g, ''));
createServer(async (req, res) => {
  // For the same check in a browser on a PC. A phone doesn't need it.
  res.setHeader('access-control-allow-origin', '*').setHeader('access-control-allow-headers', '*');
  const send = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const now = Date.now();
  if (req.method === 'OPTIONS') return void res.end();
  if (req.url === '/type-code') { linked = true; return void send(200, {}); }
  if (req.url === '/app/link/start') return void send(201, { code: 'BKTR-7W4N', secret: 's'.repeat(43), expiresAt: new Date(now + 600_000).toISOString() });
  if (req.url === '/app/link/poll') return void send(200, { status: linked ? 'linked' : 'waiting' });
  if (!req.headers['x-device']) return void send(401, { error: 'DEVICE_REMOVED', message: 'Not linked.' });
  if (req.url === '/app/pass') {
    const pass = { deviceId: 'd', userId: 'ada', name: 'Ada Obi', plan: 'PREMIUM', premiumUntil: new Date(now + 300 * DAY).toISOString(), issuedAt: new Date(now).toISOString(), validUntil: new Date(now + 30 * DAY).toISOString() };
    return void send(200, { pass: signPass(pass as never, loadPrivateKey(keys.privateKey)) });
  }
  if (req.url === '/app/packs') return void send(200, { format: 1, kind: 'FULL', packs: packs.map(({ data, key, ...p }) => ({ ...p, size: data.length, sha256: createHash('sha256').update(data).digest('hex'), key: key.toString('base64') })) });
  const pack = packs.find((p) => req.url === `/app/packs/${p.id}`);
  if (pack) return void res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(pack.data);
  send(404, { message: 'Not found.' });
}).listen(4798, '127.0.0.1', () => console.log('ready'));
