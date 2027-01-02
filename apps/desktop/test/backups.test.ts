import assert from 'node:assert/strict';
import { closeSync, createReadStream, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { Backups } from '../server/backups.ts';
import { School } from '../server/school.ts';
import { folder, MIN, newSchool, PASSWORD, running } from './helpers.ts';

const DAY = 24 * 60 * MIN;
const KEY = 'ACMS-ABCD-EFGH-JKMN-PQRS';

async function setUp(t: TestContext) {
  const at = folder();
  const time = { now: Date.parse('2027-01-10T08:00:00Z') };
  const s = await newSchool({ file: at.file, computers: () => 50, clock: () => time.now });
  s.school.setSetting('licenceKey', KEY);
  const home = dirname(at.file);
  const usb = join(home, 'usb');
  mkdirSync(usb);
  const backups = new Backups(s.school, null, home);
  t.after(async () => { await s.stop(); at.remove(); });
  const files = (where: string) => readdirSync(where).filter((n) => n.endsWith('.acadmate')).sort();
  const sit = async (made?: string) => {
    const exam = made ?? (await s.makeExam());
    s.school.openSignIn(exam);
    const token = await s.signIn(0);
    await s.call('POST', `/api/student/exams/${exam}/join`, { token });
    s.school.start(exam);
    return exam;
  };
  return { ...s, time, home, usb, backups, files, sit };
}

/** A PC that has never been used. */
async function newPc(t: TestContext) {
  const at = folder();
  const app = await running({ file: at.file, computers: () => 50 });
  t.after(async () => { await app.stop(); at.remove(); });
  return { ...app, home: dirname(at.file), backups: new Backups(app.school, null, dirname(at.file)) };
}

test('a backup brings a dead school PC back on a new one', async (t) => {
  const s = await setUp(t);
  const exam = await s.sit();
  s.school.end(exam);
  await s.backups.chooseFolder(s.usb);
  const [file] = s.files(s.usb);
  const made = join(s.usb, file);
  assert.deepEqual([s.files(join(s.home, 'backups')).length, s.backups.view().problem], [1, '']);
  assert.ok(!readFileSync(made).includes('SS3/0'), 'student records are locked');

  const pc = await newPc(t);
  await assert.rejects(pc.backups.restore(createReadStream(made), 'ACMS-AAAA-AAAA-AAAA-AAAA'), { code: 'wrong-key' });
  assert.equal(pc.school.needsSetup(), true);
  await pc.backups.restore(createReadStream(made), ' acms abcd efgh jkmn pqrs ');
  assert.equal((await pc.call('POST', '/api/staff/sign-in', { body: { username: 'head', password: PASSWORD } })).status, 200);
  assert.equal((await pc.call('POST', '/api/student/sign-in', { body: { admissionNo: s.people[0].admissionNo, pin: s.people[0].pin } })).status, 200);
  assert.deepEqual(pc.school.results(exam), s.school.results(exam));
  assert.equal(pc.backups.view().folder, null, 'the folder is chosen again on a new PC');
  assert.deepEqual(readdirSync(pc.home).filter((n) => n.endsWith('.tmp')), []);
});

test('restoring on the same PC keeps its questions, and sets the old data aside', async (t) => {
  const s = await setUp(t);
  await s.backups.now();
  const inside = join(s.home, 'backups');
  s.school.addClass('Added later');
  await s.backups.restore(createReadStream(join(inside, s.files(inside)[0])), KEY);
  assert.deepEqual(s.school.classes().map((c: any) => c.name), ['SS3 A']);
  assert.equal(s.school.packVersions().size, 2);
  assert.equal((await s.call('GET', '/api/classes', { token: s.admin })).status, 401, 'everyone signs in again');
  const aside = readdirSync(s.home).find((n) => n.startsWith('replaced-'))!;
  const old = await School.open({ file: join(s.home, aside), computers: () => 1 });
  assert.equal(old.classes().length, 2);
  old.close();
});

test('a damaged, cut short or foreign file changes nothing', async (t) => {
  const s = await setUp(t);
  await s.backups.now();
  const inside = join(s.home, 'backups');
  const good = readFileSync(join(inside, s.files(inside)[0]));
  const flipped = Buffer.from(good);
  flipped[good.length - 200] ^= 1;
  const renamed = Buffer.from(good.toString('latin1').replace('"students":3', '"students":4'), 'latin1');
  for (const [i, bytes] of [flipped, renamed, good.subarray(0, good.length - 100), good.subarray(0, 60), Buffer.from('hello'), Buffer.alloc(0)].entries()) {
    const file = join(s.home, `bad${i}`);
    writeFileSync(file, bytes);
    await assert.rejects(s.backups.restore(createReadStream(file), KEY), { code: /wrong-key|bad-backup/ }, `file ${i}`);
  }
  assert.equal((await s.call('GET', '/api/classes', { token: s.admin })).data.length, 1);
  assert.equal(readdirSync(s.home).some((n) => n.startsWith('replaced-') || n.endsWith('.tmp')), false);
});

test('backs up daily and after an exam, never during one, and keeps 30', async (t) => {
  const s = await setUp(t);
  await s.backups.chooseFolder(s.usb);
  await s.backups.check();
  assert.equal(s.files(s.usb).length, 1);
  const [first, second] = [await s.makeExam(), await s.makeExam()];
  s.time.now += DAY;
  const exam = await s.sit(first);
  await s.backups.check();
  await assert.rejects(s.backups.now(), /Wait until the exam is over/);
  assert.equal(s.files(s.usb).length, 1);
  s.school.end(exam);
  s.time.now += MIN;
  await s.backups.check();
  await s.backups.check();
  assert.equal(s.files(s.usb).length, 2);
  s.time.now += MIN;
  const again = await s.sit(second);
  s.school.end(again);
  s.time.now += MIN;
  await s.backups.check();
  assert.equal(s.files(s.usb).length, 3, 'the same day, because an exam ended');
  writeFileSync(join(s.usb, 'holiday.acadmate'), 'not ours');
  for (let i = 0; i < 30; i++) {
    s.time.now += DAY;
    await s.backups.check();
  }
  assert.equal(s.files(s.usb).length, 31, '30, and the one we did not make');
});

test('says so when the drive is out, still backs up on this PC, and catches up', async (t) => {
  const s = await setUp(t);
  await s.backups.chooseFolder(s.usb);
  rmSync(s.usb, { recursive: true });
  s.time.now += DAY;
  await s.backups.check();
  assert.match(s.backups.view().problem, /Plug the drive in/);
  const inside = join(s.home, 'backups');
  assert.equal(s.files(inside).length, 2);
  await s.backups.check();
  assert.equal(s.files(inside).length, 2, 'not again every few minutes');
  mkdirSync(s.usb);
  await s.backups.check();
  assert.deepEqual([s.files(s.usb).length, s.backups.view().problem], [1, '']);
});

test('only an admin at the main PC may choose the folder or restore', async (t) => {
  const s = await setUp(t);
  const post = (token?: string) => s.call('POST', '/api/restore', { token });
  assert.equal((await post()).status, 401);
  assert.equal((await post(s.teacher)).status, 401);
  assert.equal((await s.call('POST', '/api/backups/folder', { token: s.teacher, body: { folder: s.usb } })).status, 403);
  await assert.rejects(s.backups.chooseFolder('relative'), { code: 'bad-folder' });
  await assert.rejects(s.backups.chooseFolder(s.home), { code: 'bad-folder' });
});

test('clears up after a power cut in the middle', async (t) => {
  const s = await setUp(t);
  const left = join(s.home, 'acadmate-00000000-0000-0000-0000-000000000000.tmp');
  closeSync(openSync(left, 'w'));
  new Backups(s.school, null, s.home);
  assert.throws(() => statSync(left));
  const fd = openSync(join(s.home, 'mine.tmp'), 'w');
  writeSync(fd, 'x');
  closeSync(fd);
  new Backups(s.school, null, s.home);
  assert.ok(statSync(join(s.home, 'mine.tmp')));
});

test('a drive that fails never pushes out the good copies on this PC', async (t) => {
  const s = await setUp(t);
  await s.backups.chooseFolder(s.usb);
  rmSync(s.usb, { recursive: true });
  writeFileSync(s.usb, 'not a folder');
  s.time.now += DAY;
  const inside = join(s.home, 'backups');
  for (let i = 0; i < 5; i++) await s.backups.check();
  assert.equal(s.files(inside).length, 2);
  assert.match(s.backups.view().problem, /could not be made/);
  assert.match(new Backups(s.school, null, s.home).view().problem, /could not be made/, 'a restart does not hide it');
});

test('backs up again after a clock that was ahead is corrected, and keeps the new copy', async (t) => {
  const s = await setUp(t);
  const real = s.time.now;
  const inside = join(s.home, 'backups');
  mkdirSync(inside);
  for (let i = 10; i < 41; i++) writeFileSync(join(inside, `Acadmate 2050-01-01 00.00.${i}.acadmate`), '');
  s.school.setSetting('backedUpAt', String(Date.parse('2050-01-02')));
  s.school.setSetting('backedUpMark', s.school.examMark());
  await s.backups.check();
  const kept = s.files(inside);
  assert.equal(kept.length, 30);
  assert.match(kept[0], new RegExp(`^Acadmate ${new Date(real).getFullYear()}`));
});

test('ending an exam whose scripts were all in already still makes a backup', async (t) => {
  const s = await setUp(t);
  const exam = await s.sit();
  s.school.submitFor(exam, s.people[0].id);
  s.school.pause(exam);
  s.time.now += MIN;
  await s.backups.check();
  const inside = join(s.home, 'backups');
  assert.equal(s.files(inside).length, 1);
  s.time.now += MIN;
  s.school.end(exam);
  await s.backups.check();
  assert.equal(s.files(inside).length, 2);
});

test('a folder chosen during a backup gets its own', async (t) => {
  const s = await setUp(t);
  await s.backups.chooseFolder(s.usb);
  const other = join(s.home, 'other');
  const first = s.backups.now();
  await Promise.all([first, s.backups.chooseFolder(other)]);
  assert.equal(s.files(other).length, 1);
});

test('a sign-in that is being checked during a restore has to start again', async (t) => {
  const s = await setUp(t);
  await s.backups.now();
  const spare = join(s.home, 'spare.db');
  await s.school.copyTo(spare);
  const late = s.school.staffSignIn('head', PASSWORD, { pcId: 'x', address: '1' });
  await s.school.replaceWith(spare, join(s.home, 'aside.db'));
  await assert.rejects(late, /just restored/);
});

test('a drive that hangs holds up only its own copies, and another can be chosen', async (t) => {
  const s = await setUp(t);
  await s.backups.chooseFolder(s.usb);
  const inner = s.backups as any;
  const save = inner.save;
  let letGo: (() => void) | undefined;
  inner.save = (copy: string, to: string, ...rest: unknown[]) => (to === s.usb ? new Promise<void>((done) => { letGo = done; }) : save.call(s.backups, copy, to, ...rest));
  s.time.now += DAY;
  const stuck = s.backups.check();
  // Once it reaches the drive, this PC's copy is completely done.
  while (!letGo) await new Promise((r) => setTimeout(r, 5));
  s.time.now += DAY;
  await s.backups.check();
  assert.equal(s.files(join(s.home, 'backups')).length, 3, 'this PC still gets its daily copy');
  const other = join(s.home, 'other');
  await s.backups.chooseFolder(other);
  const saved = s.backups.view().lastOutside;
  s.time.now += MIN;
  letGo!();
  await stuck;
  assert.equal(s.files(other).length, 1);
  assert.equal(s.backups.view().lastOutside, saved, 'the old drive does not count for the new one');
});

test('a copy that can’t be read back blames the drive, not the key', async (t) => {
  const s = await setUp(t);
  await s.backups.chooseFolder(s.usb);
  (s.backups as any).key = () => { let n = 0; return { toString: () => `${n++}`, replace: () => `${n++}`, toUpperCase: () => `${n++}`, trim: () => `${n++}` }; };
  await assert.rejects(s.backups.now(), /could not be read back/);
});

test('a backup whose first line was changed is called damaged', async (t) => {
  const s = await setUp(t);
  await s.backups.chooseFolder(s.usb);
  const made = join(s.usb, s.files(s.usb)[0]);
  const text = readFileSync(made, 'latin1').replace(/"iv":"[^"]*"/, '"iv":""');
  writeFileSync(made, text, 'latin1');
  await assert.rejects(s.backups.restore(createReadStream(made), KEY), { code: 'wrong-key', message: /or the file is damaged/ });
});

test('people being added during a restore are not put in the restored school', async (t) => {
  const s = await setUp(t);
  const spare = join(s.home, 'spare.db');
  await s.school.copyTo(spare);
  const staff = s.school.addStaff({ username: 'new', name: 'New', password: PASSWORD, role: 'teacher' });
  const student = s.school.addStudents(s.classId, [{ admissionNo: 'X1', name: 'X' }]);
  const list = s.school.importStudents([{ admissionNo: 'X2', name: 'X', className: 'New class' }], false);
  const failed = Promise.all([staff, student, list].map((adding) => assert.rejects(adding, /just restored/)));
  await s.school.replaceWith(spare, join(s.home, 'aside.db'));
  await failed;
});

test('a backup from a newer app says to update, and changes nothing', async (t) => {
  const s = await setUp(t);
  const spare = join(s.home, 'spare.db');
  await s.school.copyTo(spare);
  const db = new DatabaseSync(spare);
  db.exec('PRAGMA user_version = 99');
  db.close();
  await assert.rejects(s.school.replaceWith(spare, join(s.home, 'aside.db')), { name: 'EngineError', message: /Update the app/ });
  assert.equal(s.school.classes().length, 1);
});

test('this PC’s own backup folder is refused under any name', async (t) => {
  const s = await setUp(t);
  const inside = join(s.home, 'backups');
  mkdirSync(inside);
  const shortcut = join(s.home, 'shortcut');
  symlinkSync(inside, shortcut, 'junction');
  for (const folder of [inside, shortcut, s.home]) await assert.rejects(s.backups.chooseFolder(folder), /already used/);
});

test('a request still being sent during a restore is refused', async (t) => {
  const s = await setUp(t);
  const spare = join(s.home, 'spare.db');
  await s.school.copyTo(spare);
  const sent = request(`${s.base}/api/classes`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.admin}` } });
  const answer = new Promise<number>((done, fail) => sent.on('response', (res) => { res.resume(); done(res.statusCode!); }).on('error', fail));
  sent.write('{"name":');
  await new Promise((r) => setTimeout(r, 100));
  await s.school.replaceWith(spare, join(s.home, 'aside.db'));
  sent.end('"Sneaked in"}');
  assert.equal(await answer, 401);
  assert.equal(s.school.classes().length, 1);
});
