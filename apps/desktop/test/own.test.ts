import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { loadPrivateKey, newKeyPair, signPass } from '../../../acadmate-api/src/modules/licences/licence-file.ts';
import { sealPack } from '../../../acadmate-api/src/modules/packs/pack-file.ts';
import type { PackContents, PackQuestion } from '../../core/src/index.ts';
import { startOwn } from '../server/own.ts';
import { folder } from './helpers.ts';

const DAY = 24 * 60 * 60_000;
const keys = newKeyPair();

const question = (subject: string, i: number, more: Partial<PackQuestion> = {}): PackQuestion => ({
  id: `${subject}-${i}`, text: `${subject} question ${i}`, image: null, year: 2020 + (i % 3), school: null, examType: 'JAMB', difficulty: 'MEDIUM', topicId: `${subject}-t${i % 2}`, proseTextId: null,
  options: ['A', 'B', 'C', 'D'].map((label, n) => ({ id: `${subject}-${i}-${label}`, label, text: `${label}${i}`, isCorrect: n === 1 })), explanation: `Because ${i}`, ...more,
});
const contents = (code: string, n: number): PackContents => ({
  format: 1, subject: { id: code, code, name: `Subject ${code}` }, topics: [0, 1].map((t) => ({ id: `${code}-t${t}`, name: `${code} topic ${t}` })), prose: [],
  questions: [
    ...Array.from({ length: n }, (_, i) => question(code, i, i === 0 ? { image: 'pic' } : {})),
    ...(code === 'ENG' ? Array.from({ length: 12 }, (_, i) => question('novel', i, { proseTextId: 'novel', topicId: null })) : []),
    ...(code === 'MTH' ? [question('waec', 1, { examType: 'WAEC' })] : []),
  ],
  images: { pic: { type: 'image/png', base64: 'AAAA' } },
});

async function setUp(t: TestContext) {
  const at = folder();
  const web = {
    linked: false, removed: false, removedFiles: false, down: false, premium: true, page: false, name: 'Ada Obi', userId: 'ada', downloads: [] as string[], codes: 0, damage: '', attempts: [] as any[], refuse: '', slowMs: 0,
    packs: new Map<string, ReturnType<typeof make>>(), time: Date.now(),
  };
  const make = (code: string, n: number, kind: 'FULL' | 'SAMPLE', version = 1) => {
    const { key, data } = sealPack(contents(code, n) as never);
    return { id: `${code}-${kind}-${version}`, kind, subject: { id: code, code, name: `Subject ${code}` }, version, questions: n, key, data };
  };
  for (const code of ['ENG', 'MTH', 'PHY', 'CHM', 'BIO']) for (const [kind, n] of [['FULL', 50], ['SAMPLE', 6]] as const) web.packs.set(`${code}-${kind}`, make(code, n, kind));
  const server = createServer(async (req, res) => {
    const send = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (web.down) return void res.destroy();
    if (web.page) return void res.end('<html>Sign in to WiFi</html>');
    if (req.url === '/app/link/start') return void send(201, { code: `BCDF-234${++web.codes}`, secret: `secret${web.codes}`, expiresAt: new Date(web.time + 600_000).toISOString() });
    if (req.url === '/app/link/poll') return void send(200, { status: web.linked ? 'linked' : 'waiting' });
    if (!req.headers['x-device'] || web.removed) return void send(401, { error: 'DEVICE_REMOVED', message: 'This app is no longer linked. Link it again.' });
    if (req.url === '/app/pass') {
      const pass = { deviceId: 'd', userId: web.userId, name: web.name, plan: web.premium ? 'PREMIUM' : 'FREE', premiumUntil: web.premium ? new Date(web.time + 200 * DAY).toISOString() : null, issuedAt: new Date(web.time).toISOString(), validUntil: new Date(web.time + 30 * DAY).toISOString() };
      return void send(200, { pass: signPass(pass as never, loadPrivateKey(keys.privateKey)) });
    }
    if (req.url === '/app/attempts') {
      let text = '';
      for await (const part of req) text += part;
      const sent = JSON.parse(text);
      if (web.refuse === sent.id) return void send(400, { statusCode: 400, error: 'Bad Request', message: ['id is wrong'] });
      web.attempts.push(sent);
      return void send(200, { saved: true });
    }
    const packs = [...web.packs.values()].filter((p) => p.kind === (web.premium ? 'FULL' : 'SAMPLE'));
    if (req.url === '/app/packs') return void send(200, { format: 1, kind: web.premium ? 'FULL' : 'SAMPLE', packs: packs.map(({ key, data, kind: _, ...p }) => ({ ...p, size: data.length, sha256: createHash('sha256').update(data).digest('hex'), key: key.toString('base64') })) });
    if (web.removedFiles) return void send(401, { error: 'DEVICE_REMOVED', message: 'This app is no longer linked. Link it again.' });
    const pack = packs.find((p) => req.url === `/app/packs/${p.id}`)!;
    web.downloads.push(pack.id);
    if (web.slowMs) await new Promise((r) => setTimeout(r, web.slowMs));
    if (web.damage === pack.id) return void res.end(Buffer.alloc(pack.data.length));
    res.end(pack.data);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  let own: Awaited<ReturnType<typeof startOwn>> | null = null;
  const clock = { now: web.time, tick: 0 };
  let asked = 0;
  const open = async (key?: string, more: { arrivesWhole?: boolean; silentMs?: number } = {}) => {
    await own?.stop();
    own = await startOwn({
      folder: dirname(at.file), ui: join(import.meta.dirname, '../app'), port: 0, key,
      engine: { api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, publicKey: keys.publicKey, deviceName: 'Ada’s PC', appVersion: '1.0.0', clock: () => clock.now, // Real ticks are not whole numbers.
      ticks: () => clock.now - web.time + clock.tick + (asked++ % 2 ? 0.4 : 0.1), pollMs: 20, ...more },
    });
    return own.engine;
  };
  t.after(async () => { await own?.stop(); server.closeAllConnections(); server.close(); at.remove(); });
  const ask = async <T = any>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await fetch(`http://127.0.0.1:${(own!.server.address() as AddressInfo).port}/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = (await res.json()) as any;
    if (!res.ok) throw Object.assign(new Error(data.message), data);
    return data;
  };
  const until = async (what: () => Promise<boolean>) => { for (let i = 0; i < 200; i++) { if (await what()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('never happened'); };
  const ready = async (...subjects: string[]) => {
    const engine = await open();
    await ask('POST', '/own/link', {});
    web.linked = true;
    await until(async () => (await ask('GET', '/own')).subjects.length > 0);
    await ask('POST', '/own/subjects', { ids: subjects });
    await engine.finished();
    return engine;
  };
  const sit = async (id: string, right: number) => {
    const { questions } = await ask('GET', `/student/exams/${id}/paper`);
    // Option text starts with its first label, so B is always the right one, wherever it was moved.
    const answers = Object.fromEntries(questions.slice(0, right).map((q: any) => [q.id, q.options.find((o: any) => o.text.startsWith('B')).id]));
    await ask('POST', `/student/exams/${id}/answers`, { rev: 1, answers });
    return questions;
  };
  return { web, clock, open, ask, until, ready, sit, make, port: () => (own!.server.address() as AddressInfo).port };
}

test('links with a code, downloads subjects, then sits a full mock with no internet', async (t) => {
  const s = await setUp(t);
  await s.open();
  assert.equal((await s.ask('GET', '/own')).status, 'none');
  await s.ask('POST', '/own/link', {});
  assert.equal((await s.ask('GET', '/own')).link.code, 'BCDF-2341');
  s.web.linked = true;
  await s.until(async () => (await s.ask('GET', '/own')).status === 'premium');
  await s.until(async () => (await s.ask('GET', '/own')).subjects.length === 5);
  assert.equal(s.web.downloads.length, 0, 'nothing comes before the student chooses');
  await s.ask('POST', '/own/subjects', { ids: ['ENG', 'MTH', 'PHY', 'CHM'] });
  await s.until(async () => !(await s.ask('GET', '/own')).updating);
  assert.deepEqual((await s.ask('GET', '/own')).subjects.filter((x: any) => x.ready).map((x: any) => x.id), ['ENG', 'MTH', 'PHY', 'CHM']);

  s.web.down = true;
  await s.open();
  const { id } = await s.ask('POST', '/own/start', { kind: 'mock', subjectIds: ['MTH', 'PHY', 'CHM'] });
  const paper = await s.ask('GET', `/student/exams/${id}/paper`);
  assert.equal(paper.questions.length, 160);
  assert.doesNotMatch(JSON.stringify(paper), /isCorrect|Because/, 'nothing says which answer is right');
  await assert.rejects(s.ask('GET', `/student/exams/${id}/review`), { code: 'not-over' });
  await assert.rejects(s.ask('POST', `/student/exams/${id}/tell`, { questionId: paper.questions[0].id, optionId: paper.questions[0].options[0].id }), { code: 'not-writing' });
  await s.sit(id, 80);
  await s.ask('POST', `/student/exams/${id}/submit`, {});
  const review = await s.ask('GET', `/student/exams/${id}/review`);
  assert.deepEqual([review.result.score, review.result.correct, review.result.unanswered, review.questions.length], [50, 80, 80, 160]);
  assert.match(review.questions[0].explanation, /^Because/);
  const home = await s.ask('GET', '/own');
  assert.deepEqual([home.attempts.length, home.attempts[0].score, home.strengths.length], [1, 50, 4]);
  await assert.rejects(s.ask('POST', `/student/exams/${id}/answers`, { rev: 9, answers: {} }), { code: 'not-writing' });
});

test('the clock runs while the paper is open, and stops while the app is closed', async (t) => {
  const s = await setUp(t);
  await s.ready('MTH');
  const { id } = await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 20 });
  const left = async () => (await s.ask('GET', `/student/exams/${id}/state`)).timeLeft;
  assert.equal(await left(), 15 * 60_000);
  await s.sit(id, 5);
  s.clock.now += 60_000;
  assert.equal(await left(), 14 * 60_000);
  await s.open();
  s.clock.now += 5 * 60 * 60_000;
  assert.equal(await left(), 14 * 60_000, 'five hours closed cost nothing');
  assert.equal(Object.keys((await s.ask('GET', `/student/exams/${id}/paper`)).answers).length, 5);
  for (let i = 0; i < 14; i++) { s.clock.now += 60_000; await left(); }
  const state = await s.ask('GET', `/student/exams/${id}/state`);
  assert.deepEqual([state.submitted, state.timeLeft], [true, 0], 'handed in by itself');
  assert.equal((await s.ask('GET', `/student/exams/${id}/review`)).result.score, 25);
});

test('a PC whose clock has stopped or gone back still counts the time', async (t) => {
  const s = await setUp(t);
  await s.ready('MTH');
  const start = () => s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 20 });
  s.clock.now -= 400 * DAY;
  await s.open();
  const { id } = await start();
  const left = async () => (await s.ask('GET', `/student/exams/${id}/state`)).timeLeft;
  const before = await left();
  s.clock.tick += 60_000;
  assert.equal(before - (await left()), 60_000);
  s.clock.tick += 31 * DAY;
  await assert.rejects(start(), { code: 'go-online' });
});

test('studying tells the answer after each question, and only counts those answered', async (t) => {
  const s = await setUp(t);
  await s.ready('MTH');
  const choices = await s.ask('GET', '/own/subject/MTH');
  assert.deepEqual(choices.exams.map((e: any) => [e.exam, e.questions]), [['JAMB', 50], ['WAEC', 1]]);
  const { id } = await s.ask('POST', '/own/start', { kind: 'study', subjectId: 'MTH', topicId: 'MTH-t1', year: 2021, count: 5 });
  const { questions } = await s.ask('GET', `/student/exams/${id}/paper`);
  assert.ok(questions.every((q: any) => Number(q.id.split('-')[1]) % 6 === 1), 'only that topic and year');
  assert.equal((await s.ask('GET', `/student/exams/${id}/state`)).timeLeft, null);
  await assert.rejects(s.ask('POST', `/student/exams/${id}/submit`, {}), { code: 'nothing-yet' });
  const [q] = questions;
  const wrong = q.options.find((o: any) => o.text.startsWith('A')).id;
  const right = q.options.find((o: any) => o.text.startsWith('B')).id;
  const told = await s.ask('POST', `/student/exams/${id}/tell`, { questionId: q.id, optionId: wrong });
  assert.deepEqual([told.right, told.chosen], [right, wrong]);
  assert.match(told.explanation, /^Because/);
  assert.equal((await s.ask('POST', `/student/exams/${id}/tell`, { questionId: q.id, optionId: right })).chosen, wrong, 'the first answer stays');
  assert.equal((await s.ask('GET', `/student/exams/${id}/paper`)).told.length, 1);
  await s.ask('POST', `/student/exams/${id}/submit`, {});
  const review = await s.ask('GET', `/student/exams/${id}/review`);
  assert.deepEqual([review.questions.length, review.result.incorrect, review.result.unanswered], [1, 1, 0]);
});

test('a Free student gets the samples and no full mock', async (t) => {
  const s = await setUp(t);
  s.web.premium = false;
  const engine = await s.ready('ENG', 'MTH', 'PHY', 'CHM');
  assert.ok(s.web.downloads.every((d) => d.includes('SAMPLE')));
  await assert.rejects(s.ask('POST', '/own/start', { kind: 'mock', subjectIds: ['MTH', 'PHY', 'CHM'] }), { code: 'premium' });
  await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
  s.web.premium = true;
  await s.ask('POST', '/own/update', {});
  await engine.finished();
  await s.ask('POST', '/own/start', { kind: 'mock', subjectIds: ['MTH', 'PHY', 'CHM'] });
});

test('needs the internet every 30 days, even if the clock is set back', async (t) => {
  const s = await setUp(t);
  const engine = await s.ready('MTH');
  const start = () => s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
  s.clock.now += 29 * DAY;
  await start();
  s.clock.now += 2 * DAY;
  assert.equal((await s.ask('GET', '/own')).status, 'go-online');
  await assert.rejects(start(), { code: 'go-online' });
  s.clock.now -= 20 * DAY;
  await s.open();
  await assert.rejects(start(), { code: 'go-online' });
  s.web.time += 31 * DAY;
  await s.ask('POST', '/own/update', {});
  await s.until(async () => (await s.ask('GET', '/own')).status === 'premium');
  await start();
});

test('downloads only what changed, and keeps working when a download goes wrong', async (t) => {
  const s = await setUp(t);
  const engine = await s.ready('MTH', 'PHY');
  s.web.downloads = [];
  await s.ask('POST', '/own/update', {});
  await engine.finished();
  assert.deepEqual(s.web.downloads, []);
  s.web.packs.set('MTH-FULL', s.make('MTH', 40, 'FULL', 2));
  s.web.damage = 'MTH-FULL-2';
  await s.ask('POST', '/own/update', {});
  await engine.finished();
  assert.match((await s.ask('GET', '/own')).problem, /did not download properly/);
  await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 50 });
  s.web.damage = '';
  await s.ask('POST', '/own/update', {});
  await engine.finished();
  assert.equal((await s.ask('GET', '/own/subject/MTH')).exams[0].questions, 40);
  s.web.page = true;
  await s.ask('POST', '/own/update', {});
  await engine.finished();
  assert.match((await s.ask('GET', '/own')).problem, /No internet/);
});

test('a slow download is only given up on when nothing arrives, and a phone can’t tell', async (t) => {
  const s = await setUp(t);
  await s.ready('MTH');
  s.web.slowMs = 400;
  const pc = await s.open(undefined, { silentMs: 100 });
  await s.ask('POST', '/own/subjects', { ids: ['PHY'] });
  await pc.finished();
  assert.match((await s.ask('GET', '/own')).problem, /No internet/);
  const phone = await s.open(undefined, { silentMs: 100, arrivesWhole: true });
  await s.ask('POST', '/own/update', {});
  await phone.finished();
  const home = await s.ask('GET', '/own');
  assert.equal(home.problem, '');
  assert.ok(home.subjects.find((x: any) => x.id === 'PHY').ready);
});

test('a removed device stops, and another student does not see the first one’s results', async (t) => {
  const s = await setUp(t);
  const engine = await s.ready('MTH');
  const { id } = await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
  s.web.removed = true;
  s.web.linked = false;
  await s.ask('POST', '/own/update', {});
  await engine.finished();
  const view = await s.ask('GET', '/own');
  assert.deepEqual([view.status, view.attempts.length], ['none', 0]);
  await assert.rejects(s.ask('GET', `/student/exams/${id}/state`), { code: 'no-exam' });
  Object.assign(s.web, { removed: false, linked: true, userId: 'bola', name: 'Bola' });
  await s.ask('POST', '/own/link', {});
  await s.until(async () => (await s.ask('GET', '/own')).name === 'Bola');
  assert.equal((await s.ask('GET', '/own')).attempts.length, 0);
  await assert.rejects(s.ask('GET', `/student/exams/${id}/state`), { code: 'no-exam' });
});

test('only this PC’s own pages can use it', async (t) => {
  const s = await setUp(t);
  await s.open();
  const { request } = await import('node:http');
  const status = await new Promise((done) => request({ port: s.port(), path: '/api/own', headers: { host: `evil.example:${s.port()}` } }, (r) => { r.resume(); done(r.statusCode); }).end());
  assert.equal(status, 403);
  const res = await fetch(`http://127.0.0.1:${s.port()}/api/own/link`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(res.status, 409);
  assert.equal(s.web.codes, 0);
});

test('a mock waits for the full subjects after a Free student pays', async (t) => {
  const s = await setUp(t);
  s.web.premium = false;
  const engine = await s.ready('ENG', 'MTH', 'PHY', 'CHM');
  s.web.premium = true;
  s.web.damage = 'ENG-FULL-1';
  await s.ask('POST', '/own/update', {});
  await engine.finished();
  assert.equal((await s.ask('GET', '/own')).status, 'premium');
  await assert.rejects(s.ask('POST', '/own/start', { kind: 'mock', subjectIds: ['MTH', 'PHY', 'CHM'] }), { code: 'samples' });
  await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
});

test('a device removed during a download stops too', async (t) => {
  const s = await setUp(t);
  const engine = await s.ready('MTH');
  s.web.removedFiles = true;
  await s.ask('POST', '/own/subjects', { ids: ['PHY'] });
  await engine.finished();
  assert.equal((await s.ask('GET', '/own')).status, 'none');
});

test('a paper left open is not shown to the next student', async (t) => {
  const s = await setUp(t);
  const engine = await s.ready('MTH');
  const { id } = await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
  await s.sit(id, 2);
  Object.assign(s.web, { removed: true, linked: false });
  await s.ask('POST', '/own/update', {});
  await engine.finished();
  Object.assign(s.web, { removed: false, linked: true, userId: 'bola', name: 'Bola' });
  await s.ask('POST', '/own/link', {});
  await s.until(async () => (await s.ask('GET', '/own')).name === 'Bola');
  for (const what of ['state', 'paper']) await assert.rejects(s.ask('GET', `/student/exams/${id}/${what}`), { code: 'no-exam' });
});

test('a full disk loses nothing: answers and papers can be sent again', async (t) => {
  const s = await setUp(t);
  const engine = await s.ready('MTH');
  const store = (engine as any).o.store;
  const real = store.saveAttempt;
  const failing = async (what: () => Promise<unknown>) => {
    store.saveAttempt = async () => { throw new Error('disk full'); };
    await assert.rejects(what(), { code: 'failed' });
    store.saveAttempt = real;
  };
  const study = await s.ask('POST', '/own/start', { kind: 'study', subjectId: 'MTH', count: 5 });
  const [q] = (await s.ask('GET', `/student/exams/${study.id}/paper`)).questions;
  const tell = () => s.ask('POST', `/student/exams/${study.id}/tell`, { questionId: q.id, optionId: q.options[0].id });
  await failing(tell);
  await tell();
  assert.equal((await store.attempt(study.id)).answers[q.id], q.options[0].id);

  const timed = await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
  await s.sit(timed.id, 3);
  const submit = () => s.ask('POST', `/student/exams/${timed.id}/submit`, {});
  await failing(submit);
  assert.equal((await s.ask('GET', `/student/exams/${timed.id}/state`)).submitted, false);
  await submit();
  assert.equal((await store.attempt(timed.id)).result.correct, 3);
});

test('an answer can’t slip in while the paper is being marked', async (t) => {
  const s = await setUp(t);
  const engine = await s.ready('MTH');
  const { id } = await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
  const { questions } = await s.ask('GET', `/student/exams/${id}/paper`);
  const answers = { [questions[0].id]: questions[0].options.find((o: any) => o.text.startsWith('B')).id };
  const both = await Promise.allSettled([engine.handle('POST', `/student/exams/${id}/submit`), engine.handle('POST', `/student/exams/${id}/answers`, { rev: 1, answers })]);
  assert.deepEqual(both.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.equal((await s.ask('GET', `/student/exams/${id}/review`)).questions.filter((q: any) => q.chosen).length, 0);
});

test('an answer picked just before the time ran out still counts, until the answers are shown', async (t) => {
  const s = await setUp(t);
  await s.ready('MTH');
  const sitting = async () => {
    const { id } = await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
    const { questions } = await s.ask('GET', `/student/exams/${id}/paper`);
    for (let i = 0; i < 5; i++) { s.clock.now += 60_000; await s.ask('GET', `/student/exams/${id}/state`); }
    const answers = { [questions[0].id]: questions[0].options.find((o: any) => o.text.startsWith('B')).id };
    return { id, late: () => s.ask('POST', `/student/exams/${id}/answers`, { rev: 0, answers }) };
  };
  const a = await sitting();
  await a.late();
  assert.equal((await s.ask('GET', `/student/exams/${a.id}/review`)).result.correct, 1);
  await assert.rejects(a.late(), { code: 'not-writing' });
  const b = await sitting();
  s.clock.now += 61_000;
  await assert.rejects(b.late(), { code: 'not-writing' });
});

test('after 30 days a timed paper can be finished, but not opened again, and studying stops', async (t) => {
  const s = await setUp(t);
  await s.ready('MTH');
  const study = await s.ask('POST', '/own/start', { kind: 'study', subjectId: 'MTH', count: 5 });
  const timed = await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
  const [q] = (await s.ask('GET', `/student/exams/${study.id}/paper`)).questions;
  await s.sit(timed.id, 2);
  s.clock.now += 31 * DAY;
  await assert.rejects(s.ask('POST', `/student/exams/${study.id}/tell`, { questionId: q.id, optionId: q.options[0].id }), { code: 'go-online' });
  await assert.rejects(s.ask('GET', `/student/exams/${timed.id}/paper`), { code: 'go-online' });
  await s.ask('POST', `/student/exams/${timed.id}/submit`, {});
  assert.equal((await s.ask('GET', `/student/exams/${timed.id}/review`)).result.correct, 2);
});

test('with a key, only the window that holds it gets in', async (t) => {
  const s = await setUp(t);
  await s.open('k'.repeat(64));
  const get = async (cookie?: string) => (await fetch(`http://127.0.0.1:${s.port()}/api/own`, { headers: cookie ? { cookie } : {} })).status;
  assert.deepEqual([await get(), await get('acadmate-own=wrong'), await get(`x=1; acadmate-own=${'k'.repeat(64)}`)], [403, 403, 200]);
});

test('results reach the website once, when there is internet', async (t) => {
  const s = await setUp(t);
  let engine = await s.ready('MTH');
  const sitting = async (right: number) => {
    const { id } = await s.ask('POST', '/own/start', { kind: 'timed', subjectId: 'MTH', count: 5 });
    await s.sit(id, right);
    await s.ask('POST', `/student/exams/${id}/submit`, {});
    return id as string;
  };
  s.web.down = true;
  const a = await sitting(2);
  await s.ask('GET', `/student/exams/${a}/review`);
  const b = await sitting(1);
  assert.equal((await s.ask('GET', '/own')).unsent, 2);
  engine = await s.open();
  assert.equal((await s.ask('GET', '/own')).unsent, 2);

  // One the website won't take doesn't stop the other, and is tried again.
  Object.assign(s.web, { down: false, refuse: a });
  await engine.check();
  assert.deepEqual(s.web.attempts.map((x) => x.id), [b]);
  s.web.refuse = '';
  await engine.check();
  await engine.check();
  assert.deepEqual(s.web.attempts.map((x) => x.id), [b, a]);
  const sent = s.web.attempts[1];
  assert.deepEqual([sent.kind, sent.questions.length, Object.keys(sent.answers).length, sent.limitMs > 0], ['timed', 5, 2, true]);
  assert.ok(!('result' in sent) && !('paper' in sent));
  engine = await s.open();
  await engine.check();
  assert.equal(s.web.attempts.length, 2);
  assert.equal((await s.ask('GET', '/own')).unsent, 0);

  // With internet, it goes as soon as the student sees the answers. Studying sends only what was answered.
  const study = await s.ask('POST', '/own/start', { kind: 'study', subjectId: 'MTH', count: 5 });
  const [q] = (await s.ask('GET', `/student/exams/${study.id}/paper`)).questions;
  await s.ask('POST', `/student/exams/${study.id}/tell`, { questionId: q.id, optionId: q.options[0].id });
  await s.ask('POST', `/student/exams/${study.id}/submit`, {});
  await s.ask('GET', `/student/exams/${study.id}/review`);
  await s.until(async () => s.web.attempts.length === 3);
  assert.deepEqual(s.web.attempts[2].questions, [q.id]);
});
