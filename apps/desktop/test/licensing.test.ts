import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { loadPrivateKey, newKeyPair, signLicence } from '../../../acadmate-api/src/modules/licences/licence-file.ts';
import { answerSearches, search } from '../server/discovery.ts';
import { Licensing } from '../server/licensing.ts';
import { School } from '../server/school.ts';
import { folder, MIN, pack } from './helpers.ts';

const DAY = 24 * 60 * MIN;
const YEAR = 365 * DAY;
const NOW = Date.parse('2027-01-10T08:00:00Z');
const MACHINE = 'a'.repeat(40);

/** Stands in for acadmate-api, and signs with its own code. */
async function setUp(t: TestContext) {
  const keys = newKeyPair();
  const packs = [pack('MTH', 5), pack('PHY', 5)].map(([version, data, key], i) => ({ id: `p${i}`, subject: { id: ['mth', 'phy'][i], name: ['Maths', 'Physics'][i] }, version, data, key }));
  const online = { down: false, refuse: null as null | { status: number; error: string; message: string }, now: NOW, endsAt: NOW + YEAR, computers: 2, spoil: false, downloads: 0 };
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
  const open = async (machineId = MACHINE) => {
    const licensing = new Licensing({ api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, publicKey: keys.publicKey, machineId, machineName: 'Main', appVersion: '1' });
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
  const other = await s.open('b'.repeat(40));
  assert.deepEqual([other.licensing.status(), other.licensing.computers(), other.licensing.licensed()], ['wrong-pc', 0, false]);
});

test('activating corrects a PC whose clock is years out, either way', async (t) => {
  for (const wrong of ['2015-01-01', '2040-01-01']) {
    const s = await setUp(t);
    s.time.now = Date.parse(wrong);
    const { licensing, school } = await s.open();
    await licensing.activate('GOOD');
    await licensing.finished();
    assert.equal(licensing.status(), 'active');
    assert.equal(school.now(), NOW);
  }
});

test('a student PC finds the main PC', async (t) => {
  const socket = answerSearches(4700, () => 'Test School', 47_011);
  t.after(() => socket.close());
  await new Promise((done) => socket.once('listening', done));
  const found = await search(300, 47_011);
  assert.equal(found.length, 1);
  assert.deepEqual([found[0].port, found[0].school], [4700, 'Test School']);
});
