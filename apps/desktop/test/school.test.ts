import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { School } from '../server/school.ts';
import { folder, MIN, newSchool, pack, running } from './helpers.ts';

async function school(t: TestContext, o: { computers?: number; students?: number; licensed?: () => boolean } = {}) {
  const at = folder();
  const time = { now: Date.parse('2027-01-10T08:00:00Z') };
  const options = { file: at.file, computers: () => o.computers ?? 50, licensed: o.licensed, clock: () => time.now };
  const app = await newSchool(options, o.students);
  let stop = app.stop;
  t.after(async () => { await stop(); at.remove(); });
  /** Kills the server and starts it again on the same file. */
  const restart = async () => {
    await stop();
    const next = await running(options);
    stop = next.stop;
    return next;
  };
  return { ...app, time, restart, options };
}
const right = (q: any) => q.options.find((o: any) => /Option B/.test(o.text)).id;

test('a whole exam: sign in, wait, start together, answer, submit, release', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  const ada = await s.signIn(0);
  const url = `/api/student/exams/${exam}`;
  assert.equal((await s.call('POST', `${url}/join`, { token: ada })).data.code, 'not-open');
  await s.call('POST', `/api/exams/${exam}/open`, { token: s.admin });
  assert.equal((await s.call('GET', '/api/student/exams', { token: ada })).data.length, 1);
  await s.call('POST', `${url}/join`, { token: ada });

  const before = await s.call('GET', `${url}/paper`, { token: ada });
  assert.equal(before.data.code, 'not-writing');
  assert.doesNotMatch(JSON.stringify((await s.call('GET', `${url}/state`, { token: ada })).data), /Question \d|Option/);
  const live = (await s.call('GET', `/api/exams/${exam}/live`, { token: s.admin })).data;
  assert.deepEqual(live.students.map((x: any) => x.status), ['ready', 'missing', 'missing']);

  await s.call('POST', `/api/exams/${exam}/start`, { token: s.admin });
  const raw = await s.call('GET', `${url}/paper`, { token: ada });
  assert.equal(raw.data.questions.length, 20);
  assert.doesNotMatch(JSON.stringify(raw.data), /isCorrect|SECRET|explanation/);

  const answers = Object.fromEntries(raw.data.questions.slice(0, 10).map((q: any) => [q.id, right(q)]));
  assert.equal((await s.call('POST', `${url}/answers`, { token: ada, body: { rev: 1, answers } })).status, 200);
  await s.call('POST', `${url}/submit`, { token: ada });
  assert.equal((await s.call('POST', `${url}/answers`, { token: ada, body: { rev: 2, answers } })).data.code, 'not-writing');
  assert.equal((await s.call('GET', `${url}/result`, { token: ada })).data.code, 'not-released');
  assert.equal((await s.call('POST', `/api/exams/${exam}/release`, { token: s.admin })).data.code, 'wrong-phase');
  await s.call('POST', `/api/exams/${exam}/end`, { token: s.admin });
  await s.call('POST', `/api/exams/${exam}/release`, { token: s.admin });
  const result = (await s.call('GET', `${url}/result`, { token: ada })).data;
  assert.deepEqual([result.score, result.correct, result.unanswered], [50, 10, 10]);
  const all = (await s.call('GET', `/api/exams/${exam}/results`, { token: s.teacher })).data;
  assert.deepEqual([all.length, all[0].score, all[0].class], [1, 50, 'SS3 A']);
});

test('teachers prepare exams but cannot run them, and students can do neither', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  const ada = await s.signIn(0);
  for (const step of ['open', 'start', 'pause', 'end', 'release', 'add-time']) {
    for (const token of [s.teacher, ada]) assert.equal((await s.call('POST', `/api/exams/${exam}/${step}`, { token })).status, 403);
  }
  assert.equal((await s.call('GET', `/api/exams/${exam}/results`, { token: ada })).status, 403);
  assert.equal((await s.call('GET', '/api/exams')).status, 401);
  assert.equal((await s.call('GET', '/api/student/exams', { token: s.admin })).status, 403);
  assert.equal((await s.call('POST', '/api/setup', { body: { username: 'x', name: 'x', password: 'long enough' } })).data.code, 'done');
});

test('a power cut: answers and time survive, and the admin resumes', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  const ada = await s.signIn(0);
  const url = `/api/student/exams/${exam}`;
  await s.call('POST', `${url}/join`, { token: ada });
  s.school.start(exam);
  const paper = (await s.call('GET', `${url}/paper`, { token: ada })).data;
  await s.call('POST', `${url}/answers`, { token: ada, body: { rev: 1, answers: { [paper.questions[0].id]: right(paper.questions[0]) } } });
  s.time.now += 20 * MIN;
  s.school.tick();
  s.time.now += 45 * MIN;

  const b = await s.restart();
  assert.equal(b.school.live(exam).phase, 'paused');
  assert.equal((await b.call('GET', `${url}/state`, { token: ada })).status, 401, 'students sign in again');
  const again = (await b.call('POST', '/api/student/sign-in', { pc: 'pc-0', body: { admissionNo: s.people[0].admissionNo, pin: s.people[0].pin } })).data.token;
  await b.call('POST', `${url}/join`, { token: again });
  assert.equal((await b.call('GET', `${url}/state`, { token: again })).data.timeLeft, 40 * MIN);
  b.school.resume(exam);
  const back = (await b.call('GET', `${url}/paper`, { token: again })).data;
  assert.deepEqual(back.questions, paper.questions);
  assert.deepEqual([Object.keys(back.answers).length, back.rev], [1, 1]);
  s.time.now += 40 * MIN;
  b.school.tick();
  assert.equal(b.school.live(exam).phase, 'ended');
  assert.equal(b.school.results(exam)[0].detail.correct, 1);
});

test('a clock reset by a flat battery does not give extra time', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  await s.call('POST', `/api/student/exams/${exam}/join`, { token: await s.signIn(0) });
  s.school.start(exam);
  s.time.now += 20 * MIN;
  s.school.tick();
  s.time.now = Date.parse('2015-01-01');
  const b = await s.restart();
  assert.equal(b.school.live(exam).students[0].timeLeft, 40 * MIN);
});

test('a clock set years ahead while the PC was off changes nothing either', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  await s.call('POST', `/api/student/exams/${exam}/join`, { token: await s.signIn(0) });
  s.school.start(exam);
  s.time.now += 20 * MIN;
  s.school.tick();
  s.time.now = Date.parse('2035-01-01');
  const b = await s.restart();
  b.school.resume(exam);
  assert.equal(b.school.live(exam).students[0].timeLeft, 40 * MIN);
  s.time.now += 40 * MIN;
  b.school.tick();
  assert.equal(b.school.live(exam).phase, 'ended');
});

test('a late save never replaces a newer answer', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  const ada = await s.signIn(0);
  const url = `/api/student/exams/${exam}`;
  await s.call('POST', `${url}/join`, { token: ada });
  s.school.start(exam);
  const q = (await s.call('GET', `${url}/paper`, { token: ada })).data.questions[0];
  const save = (rev: number, option: string | null) => s.call('POST', `${url}/answers`, { token: ada, body: { rev, answers: { [q.id]: option } } });
  await save(5, q.options[1].id);
  await save(4, q.options[0].id);
  assert.equal((await s.call('GET', `${url}/paper`, { token: ada })).data.answers[q.id], q.options[1].id);
  await save(6, null);
  assert.equal(s.school.live(exam).students[0].answered, 0);
  for (const body of [{ rev: 7, answers: { [q.id]: 'nope' } }, { rev: 7, answers: { nope: null } }, { rev: 'x', answers: {} }, {}]) {
    assert.equal((await s.call('POST', `${url}/answers`, { token: ada, body })).data.code, 'bad-answer');
  }
});

test('a student carries on at another PC only when the admin moves them', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  const old = await s.signIn(0);
  const url = `/api/student/exams/${exam}`;
  await s.call('POST', `${url}/join`, { token: old });
  s.school.start(exam);
  const move = () => s.call('POST', `/api/exams/${exam}/move`, { token: s.admin, body: { studentId: s.people[0].id } });
  assert.equal((await move()).data.code, 'sign-in-first');
  const fresh = await s.signIn(0, 'spare');
  assert.equal((await s.call('POST', `${url}/join`, { token: fresh })).data.code, 'other-pc');
  assert.equal((await move()).status, 200);
  assert.equal((await s.call('GET', `${url}/paper`, { token: fresh })).status, 200);
  assert.equal((await s.call('GET', `${url}/paper`, { token: old })).data.code, 'not-writing');
  assert.equal((await s.call('POST', `${url}/submit`, { token: old })).data.code, 'not-writing');
});

test('the computer limit counts PCs connected now, by address', async (t) => {
  const s = await school(t, { computers: 2, students: 4 });
  const from = (i: number, address: string, pcId = `pc-${i}`) => s.school.studentSignIn(s.people[i].admissionNo, s.people[i].pin, { pcId, address });
  await from(0, '10.0.0.1');
  await from(1, '10.0.0.1', 'made-up');
  await from(1, '10.0.0.2');
  await assert.rejects(from(2, '10.0.0.3'), { code: 'too-many-pcs' });
  await assert.rejects(from(2, '10.0.0.3', 'pc-0'), { code: 'too-many-pcs' }, 'copying an id does not help');
  s.time.now += MIN;
  await from(2, '10.0.0.3');
});

test('a student mid-exam can use a spare PC even when the room is full', async (t) => {
  const s = await school(t, { computers: 2 });
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  const from = (i: number, address: string) => s.school.studentSignIn(s.people[i].admissionNo, s.people[i].pin, { pcId: address, address });
  const { token } = await from(0, '10.0.0.1');
  await from(1, '10.0.0.2');
  s.school.join(s.school.session(token)!, exam);
  s.school.start(exam);
  await assert.rejects(from(2, '10.0.0.3'), { code: 'too-many-pcs' });
  await from(0, '10.0.0.3');
});

test('a silly amount of extra time is refused', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  await s.call('POST', `/api/student/exams/${exam}/join`, { token: await s.signIn(0) });
  s.school.start(exam);
  const add = (minutes: unknown) => s.call('POST', `/api/exams/${exam}/add-time`, { token: s.admin, body: { minutes } });
  for (const bad of [1e308, -1, '5', null]) assert.equal((await add(bad)).data.code, 'bad-length');
  await add(10);
  assert.equal(s.school.live(exam).students[0].timeLeft, 70 * MIN);
});

test('an ended licence stops new exams but not results', async (t) => {
  let licensed = true;
  const s = await school(t, { licensed: () => licensed });
  const exam = await s.makeExam();
  licensed = false;
  assert.equal((await s.call('POST', `/api/exams/${exam}/open`, { token: s.admin })).data.code, 'licence');
  assert.equal((await s.call('GET', `/api/exams/${exam}/results`, { token: s.admin })).status, 200);
});

test('guessing a PIN is slowed down, even when tries arrive together', async (t) => {
  const s = await school(t);
  const guess = (pin: string) => s.call('POST', '/api/student/sign-in', { pc: 'x', body: { admissionNo: 'ss3/0', pin } });
  const tries = await Promise.all(Array.from({ length: 12 }, () => guess('wrong')));
  assert.equal(tries.filter((r) => r.status === 401).length, 5);
  await Promise.all(Array.from({ length: 200 }, (_, i) => s.call('POST', '/api/student/sign-in', { body: { admissionNo: `fake${i}`, pin: '1' } })));
  assert.equal((await guess(s.people[0].pin)).status, 429);
  s.time.now += 2 * MIN;
  assert.equal((await guess(s.people[0].pin)).status, 200);
});

test('importing students is all or none', async (t) => {
  const s = await school(t);
  const add = (students: unknown) => s.call('POST', `/api/classes/${s.classId}/students`, { token: s.admin, body: { students } });
  assert.match((await add([{ admissionNo: 'new/1', name: 'New' }, { admissionNo: 'SS3/0', name: 'Copy' }])).data.message, /SS3\/0 is already used/);
  assert.equal((await add([{ admissionNo: 'new/1', name: 'New' }])).status, 200);
  for (const bad of [null, [], [{}], [null], 'x']) assert.equal((await add(bad)).status, 409);
});

test('an exam keeps its questions when a newer pack drops them', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  await s.school.addPack(...pack('MTH', 1));
  const b = await s.restart();
  assert.equal(b.school.examList()[0].questions, 20);
  assert.equal(b.school.subjects().find((x) => x.id === 'mth')!.questions, 1);
  b.school.openSignIn(exam);
});

test('bad requests are refused, not crashed on', async (t) => {
  const s = await school(t);
  const send = (body: string, type = 'application/json') => fetch(`${s.base}/api/staff/sign-in`, { method: 'POST', headers: { 'content-type': type }, body });
  for (const body of ['{', '[]', 'null', '"x"']) assert.equal((await send(body)).status, 409);
  assert.equal((await send('{}', 'text/plain')).status, 409);
  assert.equal((await send('{}')).status, 401);
  assert.equal((await send(JSON.stringify({ username: 'x'.repeat(2e6) })).then((r) => r.status, () => 413)), 413);
  for (const plan of [undefined, {}, { kind: 'mixed' }, { kind: 'mock', subjectIds: ['mth'] }, { kind: 'mixed', exam: 'JAMB', count: 5, parts: [{ subjectId: 'nope', weight: 1 }] }, ...[1e307, 0, '1'].map((weight) => ({ kind: 'mixed', exam: 'JAMB', count: 5, parts: [{ subjectId: 'mth', weight }, { subjectId: 'phy', weight }] }))]) {
    assert.equal((await s.call('POST', '/api/exams', { token: s.teacher, body: { title: 'x', classIds: [s.classId], shuffle: false, showResults: 'at-once', plan } })).status, 409);
  }
  assert.equal((await s.call('GET', '/api/nope')).status, 404);
});

test('data from a newer app is left alone', async (t) => {
  const s = await school(t);
  const { DatabaseSync } = await import('node:sqlite');
  await s.restart();
  const db = new DatabaseSync(s.options.file);
  db.exec('PRAGMA user_version = 99');
  db.close();
  await assert.rejects(School.open(s.options), /newer version/);
});

test('serves the screens, and nothing outside their folder', async (t) => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { request } = await import('node:http');
  const { join } = await import('node:path');
  const { serve } = await import('../server/http.ts');
  const s = await school(t);
  const dir = mkdtempSync(join(tmpdir(), 'acadmate-ui-'));
  mkdirSync(join(dir, 'ui', 'assets'), { recursive: true });
  writeFileSync(join(dir, 'ui', 'index.html'), '<p>screens</p>');
  writeFileSync(join(dir, 'ui', 'assets', 'a.js'), '1');
  writeFileSync(join(dir, 'secret.js'), 'secret');
  const server = serve(s.school, join(dir, 'ui'));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true }); });
  const { port } = server.address() as { port: number };
  // A raw request, because fetch tidies up a path with dots before sending it.
  const get = (path: string) => new Promise<{ status: number; body: string; policy: unknown }>((done, fail) => {
    request({ port, path, host: '127.0.0.1' }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d)).on('end', () => done({ status: res.statusCode!, body, policy: res.headers['content-security-policy'] }));
    }).on('error', fail).end();
  });
  for (const path of ['/', '/staff', '/staff?x=1']) assert.equal((await get(path)).body, '<p>screens</p>');
  assert.match(String((await get('/')).policy), /default-src 'none'/);
  assert.equal((await get('/assets/a.js')).status, 200);
  for (const path of ['/../secret.js', '/assets/../../secret.js', '/%2e%2e/secret.js', '/nothing']) assert.equal((await get(path)).status, 404);
  assert.equal((await get('/api/hello')).status, 200);
  assert.equal((await get('/api/staff')).status, 401);
});

test('forgets PCs that left without signing out', async (t) => {
  const s = await school(t);
  await s.signIn(0);
  await s.signIn(1);
  const kept = () => (s.school as unknown as { sessions: Map<string, unknown> }).sessions.size;
  assert.ok(kept() >= 2);
  s.time.now += 48 * 60 * MIN;
  s.school.tick();
  assert.equal(kept(), 0);
});

test('answers that arrive after time is up wait for the admin', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  const token = await s.signIn(0);
  const other = await s.signIn(1);
  const path = `/api/student/exams/${exam}`;
  for (const who of [token, other]) await s.call('POST', `${path}/join`, { token: who });
  s.school.start(exam);
  const { questions } = (await s.call('GET', `${path}/paper`, { token })).data;
  const right = (i: number) => questions[i].options.find((o: { text: string }) => o.text.startsWith('Option B')).id as string;
  await s.call('POST', `${path}/answers`, { token, body: { rev: 1, answers: { [questions[0].id]: right(0) } } });
  const late = { answers: { [questions[0].id]: right(0), [questions[1].id]: right(1) } };
  assert.equal((await s.call('POST', `${path}/late`, { token, body: late })).data.code, 'not-late');
  await s.call('POST', `${path}/submit`, { token: other });
  s.time.now += 61 * MIN;
  s.school.tick();

  const mine = () => (s.school.results(exam) as any[]).find((r) => r.id === s.people[0].id);
  assert.equal((await s.call('POST', `${path}/late`, { token: other, body: late })).data.code, 'not-late', 'handed in by the student');
  assert.equal((await s.call('POST', `${path}/late`, { token, body: { answers: { nope: 'x' } } })).data.code, 'bad-answer');
  const marked = s.school.examMark();
  assert.equal((await s.call('POST', `${path}/late`, { token, body: late })).status, 200);
  assert.notEqual(s.school.examMark(), marked, 'waiting answers are backed up too');
  await s.call('POST', `${path}/late`, { token, body: { answers: { [questions[2].id]: right(2) } } });
  assert.deepEqual([mine().detail.correct, mine().late.count, mine().late.status], [1, 2, 'waiting']);
  assert.equal(mine().late.afterMs, MIN);

  const decide = (who: string) => s.call('POST', `/api/exams/${exam}/late`, { token: who, body: { studentId: s.people[0].id, add: true } });
  assert.equal((await decide(s.teacher)).status, 403);
  assert.equal((await decide(s.admin)).status, 200);
  assert.deepEqual([mine().detail.correct, mine().late.status], [3, 'added']);
  assert.equal((await s.call('POST', `${path}/late`, { token, body: { answers: { [questions[3].id]: right(3) } } })).data.code, 'not-late', 'already decided');
  assert.equal((await decide(s.admin)).data.code, 'no-late');
  assert.equal((await s.call('GET', `${path}/state`, { token })).data.late, 'added');
});

test('a moved student gets the answers stuck on the old PC, and newer choices win', async (t) => {
  const s = await school(t);
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  const old = await s.signIn(0, 'old');
  const path = `/api/student/exams/${exam}`;
  const late = (token: string, answers: object) => s.call('POST', `${path}/late`, { token, body: { answers } });
  await s.call('POST', `${path}/join`, { token: old });
  s.school.start(exam);
  const { questions: q } = (await s.call('GET', `${path}/paper`, { token: old })).data;
  const pick = (i: number, n: number) => ({ [q[i].id]: q[i].options[n].id as string });
  await s.call('POST', `${path}/answers`, { token: old, body: { rev: 1, answers: { ...pick(0, 0), ...pick(3, 0) } } });
  s.time.now += MIN;
  const spare = await s.signIn(0, 'new');
  assert.equal((await late(spare, pick(1, 1))).data.code, 'not-late', 'never sat here');
  s.school.move(exam, s.people[0].id);
  s.time.now += MIN;
  const paper = (await s.call('GET', `${path}/paper`, { token: spare })).data;
  await s.call('POST', `${path}/answers`, { token: spare, body: { rev: paper.rev + 1, answers: pick(0, 2) } });

  assert.equal((await late(old, { ...pick(0, 1), ...pick(1, 1), ...pick(3, 1) })).status, 200);
  const saved = async () => (await s.call('GET', `${path}/paper`, { token: spare })).data.answers;
  assert.deepEqual(await saved(), { ...pick(0, 2), ...pick(1, 1), ...pick(3, 1) });
  assert.equal((await s.call('GET', `${path}/state`, { token: spare })).data.handovers, 1);
  await s.call('POST', `${path}/answers`, { token: spare, body: { rev: paper.rev + 2, answers: pick(1, 3) } });
  assert.deepEqual(await saved(), { ...pick(0, 2), ...pick(1, 3), ...pick(3, 1) });

  // The same after time is up, but then the admin decides.
  s.time.now += 60 * MIN;
  s.school.tick();
  await late(old, { ...pick(1, 0), ...pick(2, 1) });
  assert.equal((s.school.results(exam) as any[])[0].late.count, 1);
});
