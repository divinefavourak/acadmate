import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { loadPrivateKey, newKeyPair, signLicence } from '../../../acadmate-api/src/modules/licences/licence-file.ts';
import { EngineError } from '../../core/src/index.ts';
import { answerSearches, search } from '../server/discovery.ts';
import { Licensing, type LicensingOptions } from '../server/licensing.ts';
import { School } from '../server/school.ts';
import { folder, MIN, pack } from './helpers.ts';

const DAY = 24 * 60 * MIN;
const YEAR = 365 * DAY;
const NOW = Date.parse('2027-01-10T08:00:00Z');
const MACHINE = 'a'.repeat(40);

interface Refusal { status: number; error: string; message: string }

/** Stands in for acadmate-api, and signs with its own code. */
async function setUp(t: TestContext) {
  const keys = newKeyPair();
  const packs = [pack('MTH', 5), pack('PHY', 5)].map(([version, data, key], i) => ({ id: `p${i}`, subject: { id: ['mth', 'phy'][i], name: ['Maths', 'Physics'][i] }, version, data, key }));
  const online = { down: false, refuse: null as null | Refusal, refusePacks: null as null | Refusal, now: NOW, endsAt: NOW + YEAR, computers: 2, spoil: false, downloads: 0 };
  const server = createServer(async (req, res) => {
    const send = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (online.down) return void req.socket.destroy();
    if (online.refuse) return void send(online.refuse.status, online.refuse);
    if (req.url === '/app/licences/activate') {
      let text = '';
      for await (const part of req) text += part;
      const { key, machineId } = JSON.parse(text);
      if (key !== 'GOOD') return void send(404, { error: 'Not Found', message: 'That licence key isn’t right.' });
      return void send(200, {
        licence: signLicence({ licenceId: 'l', activationId: 'a', school: 'Test School', computers: online.computers, machineId, startsAt: new Date(NOW - DAY).toISOString(), endsAt: new Date(online.endsAt).toISOString(), graceDays: 14, issuedAt: new Date(online.now).toISOString() }, loadPrivateKey(keys.privateKey)),
      });
    }
    if (!String(req.headers['x-licence']).startsWith('ACL1.')) return void send(401, { error: 'x', message: 'A valid school licence is needed.' });
    if (online.refusePacks) return void send(online.refusePacks.status, online.refusePacks);
    if (req.url === '/app/packs') {
      return void send(200, { packs: packs.map(({ data, key, ...p }) => ({ ...p, size: data.length, sha256: createHash('sha256').update(data).digest('hex'), key: Buffer.from(key).toString('base64') })) });
    }
    online.downloads++;
    const data = Buffer.from(packs.find((p) => req.url === `/app/packs/${p.id}`)!.data);
    if (online.spoil) data[40] ^= 1;
    res.end(data);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const at = folder();
  const time = { now: NOW };
  const opened: School[] = [];
  const open = async (more: Partial<LicensingOptions> = {}) => {
    const licensing = new Licensing({ api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, publicKey: keys.publicKey, machineId: MACHINE, machineName: 'Main', appVersion: '1', pcClock: () => time.now, ...more });
    const school = await School.open({ file: at.file, computers: licensing.computers, licensed: licensing.licensed, clock: () => time.now });
    await licensing.attach(school);
    opened.push(school);
    return { licensing, school };
  };
  const close = () => opened.splice(0).forEach((s) => s.close());
  t.after(() => { close(); server.closeAllConnections(); server.close(); at.remove(); });
  return { online, packs, time, open, close };
}

test('activates, downloads the questions, and then works without internet', async (t) => {
  const s = await setUp(t);
  const { licensing, school } = await s.open();
  assert.deepEqual([licensing.status(), licensing.computers(), licensing.licensed()], ['none', 0, false]);
  await assert.rejects(licensing.activate('WRONG'), /isn’t right/);
  await licensing.activate('GOOD');
  await licensing.finished();
  assert.equal(licensing.view().problem, '');
  assert.deepEqual([licensing.status(), licensing.computers(), school.subjects().length], ['active', 2, 2]);

  s.online.down = true;
  s.close();
  const again = await s.open();
  assert.deepEqual([again.licensing.status(), again.licensing.computers(), again.school.subjects().length], ['active', 2, 2]);
});

test('an update takes only what changed, and a damaged download changes nothing', async (t) => {
  const s = await setUp(t);
  const { licensing, school } = await s.open();
  await licensing.activate('GOOD');
  await licensing.finished();
  assert.equal(s.online.downloads, 2);
  const [, data, key] = pack('PHY', 9);
  Object.assign(s.packs[1], { version: 2, data, key });
  s.online.spoil = true;
  licensing.startUpdate();
  await licensing.finished();
  assert.match(licensing.view().problem, /did not download properly/);
  assert.equal(school.packVersions().get('phy'), 1);
  s.online.spoil = false;
  s.online.computers = 30;
  licensing.startUpdate();
  await licensing.finished();
  assert.equal(s.online.downloads, 4);
  assert.deepEqual([school.packVersions().get('phy'), school.subjects().find((x) => x.id === 'phy')?.questions, licensing.computers()], [2, 9, 30]);
});

test('has 14 days of grace, then starts no exams, and a renewal brings it back', async (t) => {
  const s = await setUp(t);
  const { licensing } = await s.open();
  await licensing.activate('GOOD');
  await licensing.finished();
  s.time.now = NOW + YEAR + DAY;
  assert.deepEqual([licensing.status(), licensing.licensed()], ['grace', true]);
  s.time.now = NOW + YEAR + 15 * DAY;
  assert.deepEqual([licensing.status(), licensing.licensed()], ['ended', false]);
  Object.assign(s.online, { now: s.time.now, endsAt: NOW + 2 * YEAR });
  await licensing.check();
  assert.deepEqual([licensing.status(), licensing.licensed()], ['active', true]);
});

test('stops when the licence is cancelled, but not when the internet is off', async (t) => {
  const s = await setUp(t);
  const { licensing } = await s.open();
  await licensing.activate('GOOD');
  await licensing.finished();
  s.time.now += 2 * DAY;
  s.online.down = true;
  await licensing.check();
  assert.deepEqual([licensing.status(), licensing.view().problem], ['active', '']);
  s.online.down = false;
  s.online.refuse = { status: 403, error: 'LICENCE_REVOKED', message: 'This licence has been cancelled.' };
  await licensing.check();
  assert.deepEqual([licensing.status(), licensing.licensed()], ['stopped', false]);
  s.close();
  assert.equal((await s.open()).licensing.status(), 'stopped');
});

test('copying the data to another PC does not copy the licence', async (t) => {
  const s = await setUp(t);
  const { licensing } = await s.open();
  await licensing.activate('GOOD');
  await licensing.finished();
  s.close();
  const other = await s.open({ machineId: 'b'.repeat(40) });
  assert.deepEqual([other.licensing.status(), other.licensing.computers(), other.licensing.licensed()], ['wrong-pc', 0, false]);
});

test('activating corrects a PC whose clock is years out, either way', async (t) => {
  for (const wrong of ['2015-01-01', '2040-01-01'].map((d) => Date.parse(d))) {
    const s = await setUp(t);
    s.time.now = wrong;
    const { licensing, school } = await s.open();
    await licensing.activate('GOOD');
    await licensing.finished();
    assert.equal(licensing.status(), 'active');
    assert.equal(school.now(), NOW);
    // Still right the next day, offline, with the clock still wrong.
    s.online.down = true;
    s.close();
    s.time.now += DAY;
    const next = await s.open();
    assert.equal(next.licensing.status(), 'active');
    assert.ok(Math.abs(next.school.now() - NOW) <= DAY);
    // And after someone corrects Windows.
    s.close();
    s.time.now = NOW + 3 * DAY;
    assert.equal((await s.open()).school.now(), NOW + 3 * DAY);
  }
});

test('a student PC finds the main PC', async (t) => {
  const socket = answerSearches(4700, () => 'Test School', 47_011);
  t.after(() => socket.close());
  await new Promise((done) => socket.once('listening', done));
  const found = await search(300, 47_011, ['127.0.0.1']);
  assert.equal(found.length, 1);
  assert.deepEqual([found[0].port, found[0].school], [4700, 'Test School']);
});

test('a licence cancelled between two requests stops too', async (t) => {
  const s = await setUp(t);
  const { licensing } = await s.open();
  await licensing.activate('GOOD');
  await licensing.finished();
  s.online.refusePacks = { status: 403, error: 'LICENCE_REVOKED', message: 'This licence has been cancelled.' };
  licensing.startUpdate();
  await licensing.finished();
  assert.deepEqual([licensing.status(), licensing.licensed()], ['stopped', false]);
});

test('an automatic check still shows a damaged download', async (t) => {
  const s = await setUp(t);
  const { licensing } = await s.open();
  await licensing.activate('GOOD');
  await licensing.finished();
  Object.assign(s.packs[1], { version: 2 });
  s.online.spoil = true;
  s.time.now += 2 * DAY;
  await licensing.check();
  assert.match(licensing.view().problem, /did not download properly/);
});

test('says so when the date is why the internet looks off', async (t) => {
  const s = await setUp(t);
  s.time.now = Date.parse('2015-01-01');
  const { licensing } = await s.open({ fetch: async () => { throw new Error('certificate'); } });
  await assert.rejects(licensing.activate('GOOD'), /date is wrong. It says 1 January 2015/);
});

test('leaves nothing running when the port is taken', async (t) => {
  const { startSchool } = await import('../server/start.ts');
  const busy = createServer().listen(0);
  await new Promise((done) => busy.once('listening', done));
  const at = folder();
  t.after(() => { busy.close(); at.remove(); });
  const timers = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
  const before = timers();
  const { dirname } = await import('node:path');
  await assert.rejects(startSchool({ folder: dirname(at.file), ui: dirname(at.file), port: (busy.address() as AddressInfo).port, licence: 5 }), { code: 'EADDRINUSE' });
  await new Promise((done) => setImmediate(done));
  assert.equal(timers(), before);
});

test('a restored school says when its licence is still on the old computer', async (t) => {
  const { Backups } = await import('../server/backups.ts');
  const { createReadStream, mkdtempSync, readdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const home = mkdtempSync(join(tmpdir(), 'acadmate-'));
  const s = await setUp(t);
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const old = await s.open();
  await old.school.setUp({ username: 'head', name: 'Head', password: 'correct horse' });
  await old.licensing.activate('GOOD');
  await old.licensing.finished();
  await new Backups(old.school, old.licensing, home).now();
  const made = join(home, 'backups', readdirSync(join(home, 'backups'))[0]);
  s.close();

  const next = await s.open({ machineId: 'b'.repeat(40) });
  const backups = new Backups(next.school, next.licensing, home);
  s.online.refuse = { status: 409, error: 'LICENCE_IN_USE', message: 'This licence is on another computer.' };
  assert.equal(await backups.restore(createReadStream(made), 'GOOD'), 'This licence is on another computer.');
  assert.equal(next.school.needsSetup(), false, 'the data is back all the same');
  assert.equal(next.licensing.licensed(), false);
  s.online.refuse = null;
  assert.equal(await backups.restore(createReadStream(made), 'GOOD'), '');
  await next.licensing.finished();
  assert.equal(next.licensing.status(), 'active');

  // A paused exam in the backup stops the questions from downloading.
  next.school.packVersions = () => new Map();
  next.licensing.startUpdate = () => { throw new EngineError('exam-on', 'Wait until the exam is over, then update.'); };
  assert.match(await backups.restore(createReadStream(made), 'GOOD'), /Wait until the exam is over/);
});
