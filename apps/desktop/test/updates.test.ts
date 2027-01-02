import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { newerVersion } from '../../core/src/index.ts';
import { startSchool } from '../server/start.ts';
import { Updates, type UpdatesOptions } from '../server/updates.ts';
import { folder, PASSWORD } from './helpers.ts';

const INSTALLER = Buffer.from(Array.from({ length: 400_000 }, (_, i) => (i * 31) % 251));

/** A website with a notice and an installer, signed with the real release tool. */
async function setUp(t: TestContext) {
  const at = folder();
  const dir = dirname(at.file);
  const key = join(dir, 'key.txt');
  const release = (...args: string[]) => execFileSync('node', ['release.mjs', ...args, '--key', key], { encoding: 'utf8', stdio: 'pipe' });
  const publicKey = release('key').trim().split('\n').at(-1)!;
  const web = { notice: '', file: INSTALLER, stopAt: 0, hang: false, page: false, ranges: [] as string[] };
  const server = createServer((req, res) => {
    if (web.page) return void res.end('<html>Sign in to WiFi</html>');
    if (req.url === '/windows.txt') return void res.writeHead(web.notice ? 200 : 404).end(web.notice);
    const from = Number(req.headers.range?.match(/^bytes=(\d+)-$/)?.[1] ?? 0);
    web.ranges.push(req.headers.range ?? 'all');
    res.writeHead(from ? 206 : 200, { 'content-length': web.file.length - from, ...(from ? { 'content-range': `bytes ${from}-${web.file.length - 1}/${web.file.length}` } : {}) });
    if (!web.stopAt) return void res.end(web.file.subarray(from));
    res.write(web.file.subarray(from, web.stopAt), () => { if (!web.hang) setTimeout(() => res.destroy(), 50); });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  /** Closed before the folder goes, as Windows won't delete an open file. */
  const closing: (() => Promise<void>)[] = [];
  t.after(async () => { for (const close of closing) await close(); server.closeAllConnections(); server.close(); at.remove(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const sign = (version: string, data = INSTALLER) => {
    const installer = join(dir, `Acadmate-Setup-${version}.exe`);
    writeFileSync(installer, data);
    release('sign', '--installer', installer, '--url', `${base}/setup.exe`, '--notes', `What is new in ${version}`, '--out', join(dir, 'windows.txt'));
    return (web.notice = readFileSync(join(dir, 'windows.txt'), 'utf8'));
  };
  const home = { exam: false, backups: 0, installed: [] as string[] };
  const options = (more: Partial<UpdatesOptions> = {}): UpdatesOptions => ({ url: `${base}/windows.txt`, publicKey, version: '1.9.0', folder: join(dir, 'updates'), install: async (file) => { home.installed.push(file); }, ...more });
  const open = async (more: Partial<UpdatesOptions> = {}) => {
    const u = new Updates(options(more), { examOn: () => home.exam, backUp: async () => { home.backups++; } });
    await u.open();
    return u;
  };
  return { dir, web, sign, home, open, options, closing };
}

test('compares versions as numbers', () => {
  assert.deepEqual([['1.10.0', '1.9.0'], ['2.0.0', '1.9.9'], ['1.0.0', '1.0.0'], ['1.9.0', '1.10.0']].map(([a, b]) => newerVersion(a, b)), [true, true, false, false]);
});

test('finds, downloads and installs a new version, but only when asked', async (t) => {
  const s = await setUp(t);
  const u = await s.open();
  await u.look();
  assert.deepEqual([u.view().newer, u.view().problem], [null, ''], 'nothing released yet');
  s.sign('1.10.0');
  await u.look();
  assert.deepEqual(u.view().newer, { version: '1.10.0', notes: 'What is new in 1.10.0' });
  assert.deepEqual([u.view().size, u.view().ready, s.web.ranges.length], [INSTALLER.length, false, 0], 'nothing big comes by itself');
  await assert.rejects(u.install(), /Download the new version first/);
  u.startDownload();
  assert.throws(() => u.startDownload(), /already busy/);
  await u.finished();
  assert.equal(u.view().ready, true);
  await u.install();
  assert.equal(s.home.backups, 1);
  assert.deepEqual(readFileSync(s.home.installed[0]), INSTALLER);

  // The new app knows it is up to date, and keeps the file for student PCs.
  const after = await s.open({ version: '1.10.0' });
  assert.deepEqual([after.view().newer, after.view().ready, after.forStudents()?.name], [null, true, 'Acadmate-Setup-1.10.0.exe']);
  await assert.rejects(after.install());
});

test('a broken download carries on, and a WiFi sign-in page does not spoil it', async (t) => {
  const s = await setUp(t);
  s.sign('2.0.0');
  s.web.stopAt = 150_000;
  let u = await s.open({ silentMs: 300 });
  await u.look();
  u.startDownload();
  await u.finished();
  assert.match(u.view().problem, /carries on/);
  const got = u.view().got;
  assert.ok(got > 0 && got <= 150_000);
  s.web.page = true;
  u.startDownload();
  await u.finished();
  await assert.rejects(u.look(), /could not be trusted/);
  assert.equal(u.view().got, got);
  // After a restart too. This time the connection goes quiet without closing.
  Object.assign(s.web, { page: false, stopAt: 300_000, hang: true });
  u = await s.open({ silentMs: 300 });
  assert.equal(u.view().got, got);
  u.startDownload();
  await u.finished();
  assert.match(u.view().problem, /carries on/);
  s.web.stopAt = 0;
  u.startDownload();
  await u.finished();
  assert.deepEqual([u.view().ready, u.view().problem], [true, '']);
  assert.ok(s.web.ranges.slice(1).every((r) => r.startsWith('bytes=')), s.web.ranges.join());
});

test('takes nothing that we did not sign, or that was changed', async (t) => {
  const s = await setUp(t);
  const old = s.sign('2.0.0');
  const u = await s.open();
  s.web.notice = old.replace(/^(ACR1\.)(.)/, (_, a, b) => a + (b === 'e' ? 'f' : 'e'));
  await assert.rejects(u.look(), /could not be trusted/);
  assert.equal(u.view().newer, null);
  // The right size, but not the right file.
  s.web.notice = old;
  s.web.file = Buffer.from(INSTALLER).fill(1, 0, 10);
  await u.look();
  u.startDownload();
  await u.finished();
  assert.match(u.view().problem, /did not download properly/);
  assert.deepEqual(readdirSync(join(s.dir, 'updates')), ['release.txt']);
  s.web.file = INSTALLER;
  u.startDownload();
  await u.finished();
  // Swapped while it lay on the disk.
  writeFileSync(join(s.dir, 'updates', 'Acadmate-Setup-2.0.0.exe'), Buffer.alloc(INSTALLER.length));
  await assert.rejects(u.install(), /damaged/);
  assert.deepEqual([s.home.installed, u.view().ready], [[], false]);

  // A newer one replaces it, and an older notice can't bring the old one back.
  s.sign('2.1.0');
  await u.look();
  s.web.notice = old;
  await u.look();
  assert.equal(u.view().newer?.version, '2.1.0');
});

test('never downloads or installs during an exam', async (t) => {
  const s = await setUp(t);
  s.sign('2.0.0');
  const u = await s.open();
  await u.look();
  s.home.exam = true;
  assert.throws(() => u.startDownload(), /exam is over/);
  s.home.exam = false;
  u.startDownload();
  await u.finished();
  s.home.exam = true;
  await assert.rejects(u.install(), /Finish the open exam/);
  assert.equal(u.forStudents(), null);
  assert.deepEqual(s.home.installed, []);
});

test('no exam can open while Windows asks for permission, or once it has said yes', async (t) => {
  const s = await setUp(t);
  s.sign('2.0.0');
  let answer!: (yes: boolean) => void;
  const u = await s.open({ install: () => new Promise((done, no) => { answer = (yes) => (yes ? done() : no(new Error('no'))); }) });
  await u.look();
  u.startDownload();
  await u.finished();
  for (const yes of [false, true]) {
    u.mustNotBeInstalling();
    answer = undefined!;
    const installing = u.install();
    while (!answer) await new Promise((r) => setTimeout(r, 5));
    assert.throws(() => u.mustNotBeInstalling(), { code: 'updating' });
    answer(yes);
    await (yes ? installing : assert.rejects(installing));
  }
  assert.throws(() => u.mustNotBeInstalling(), { code: 'updating' }, 'the app is closing');
});

test('reads only the start of a long answer', async (t) => {
  const s = await setUp(t);
  let sent = 0;
  const body = () => new ReadableStream({ pull: (c) => { sent += 16_384; if (sent > 50_000_000) c.close(); else c.enqueue(new Uint8Array(16_384)); } });
  const u = await s.open({ fetch: (async () => new Response(body())) as typeof fetch });
  await assert.rejects(u.look(), /could not be trusted/);
  assert.ok(sent < 100_000);
});

test('if Windows or the backup says no, nothing changes', async (t) => {
  const s = await setUp(t);
  s.sign('2.0.0');
  const u = await s.open({ install: async () => { throw new Error('no'); } });
  await u.look();
  u.startDownload();
  await u.finished();
  await assert.rejects(u.install());
  assert.deepEqual([u.view().doing, u.view().ready], ['nothing', true]);
});

test('admins use it from the School page, and student PCs get the installer', async (t) => {
  const s = await setUp(t);
  s.sign('2.0.0');
  const home = join(s.dir, 'school');
  const ui = join(s.dir, 'ui');
  mkdirSync(ui);
  writeFileSync(join(ui, 'index.html'), 'x');
  const app = await startSchool({ folder: home, ui, port: 0, licence: 5, updates: s.options() });
  s.closing.push(app.stop);
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, token = '', body?: object) => {
    const res = await fetch(`${base}/api${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
    return { status: res.status, data: (await res.json()) as any };
  };
  await call('POST', '/setup', '', { username: 'head', name: 'Head', password: PASSWORD });
  const admin = (await call('POST', '/staff/sign-in', '', { username: 'head', password: PASSWORD })).data.token;
  await call('POST', '/staff', admin, { username: 'teach', name: 'Teacher', password: PASSWORD, role: 'teacher' });
  const teacher = (await call('POST', '/staff/sign-in', '', { username: 'teach', password: PASSWORD })).data.token;
  for (const path of ['check', 'download', 'install']) assert.equal((await call('POST', `/updates/${path}`, teacher)).status, 403);
  assert.equal((await fetch(`${base}/setup/app`)).status, 404);
  assert.match(await (await fetch(`${base}/setup`)).text(), /installer is not available now/);
  assert.equal((await call('POST', '/updates/check', admin)).status, 200);
  await call('POST', '/updates/download', admin);
  while ((await call('GET', '/updates', admin)).data.doing !== 'nothing') await new Promise((next) => setTimeout(next, 20));
  assert.match(await (await fetch(`${base}/setup`)).text(), /href="\/setup\/app"/);
  const file = await fetch(`${base}/setup/app`);
  assert.equal(file.headers.get('content-disposition'), 'attachment; filename="Acadmate-Setup-2.0.0.exe"');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), INSTALLER);
  assert.equal((await call('POST', '/updates/install', admin)).status, 200);
  assert.equal(s.home.installed.length, 1);
  assert.equal((await call('POST', '/exams/any/open', admin)).data.code, 'updating');
});
