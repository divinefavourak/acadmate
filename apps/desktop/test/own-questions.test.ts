import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folder, newSchool, PASSWORD } from './helpers.ts';

const PNG = { type: 'image/png', base64: 'AAAA' };

test('a teacher writes questions, and students sit them', async (t) => {
  const at = folder();
  const s = await newSchool({ file: at.file, computers: () => 50 });
  t.after(async () => { await s.stop(); at.remove(); });
  const post = (path: string, body: object = {}, token = s.teacher) => s.call('POST', path, { token, body });
  const { id } = (await post('/api/sets', { title: 'Physics test', subject: 'Physics' })).data;
  const list = [
    { text: 'The unit of ____ is', options: ['joule', 'newton'], right: 1, image: PNG },
    { text: 'Line one\n\nLine two', options: ['a', 'b', 'c'], right: null },
    { text: 'Third', options: ['yes', 'no'], right: 0 },
  ];
  assert.equal((await post(`/api/sets/${id}/questions`, { questions: list })).status, 200);
  const set = (await s.call('GET', `/api/sets/${id}`, { token: s.teacher })).data;
  assert.deepEqual(set.questions.map((q: any) => [q.text, q.right, q.pictured]), [['The unit of …… is', 1, true], ['Line one\n\nLine two', null, false], ['Third', 0, false]]);
  assert.ok(!JSON.stringify(set).includes(PNG.base64), 'pictures come one at a time');
  const picture = (token: string) => s.call('GET', `/api/questions/${set.questions[0].id}/picture`, { token });
  assert.deepEqual((await picture(s.teacher)).data.picture, PNG);
  assert.equal((await picture(await s.signIn(1))).status, 403);

  const plan = { kind: 'own', setIds: [id] };
  const exam = (more: object = {}, token = s.teacher) => post('/api/exams', { title: 'Test', classIds: [s.classId], shuffle: false, showResults: 'at-once', plan: { ...plan, ...more } }, token);
  assert.match((await exam()).data.message, /1 question with no right answer/);
  const { id: q2, text, options } = set.questions[1];
  assert.equal((await post(`/api/questions/${q2}`, { text, options, right: 2 })).status, 200);
  assert.equal((await post(`/api/questions/${set.questions[0].id}`, { ...list[0], image: undefined })).status, 200);
  const made = (await exam()).data.id;
  for (const count of [1, 2]) {
    const { questions, images } = (s.school as any).exam((await exam({ count })).data.id);
    assert.deepEqual(Object.keys(images), questions.filter((q: any) => q.image).map((q: any) => q.image), 'only the pictures it uses');
  }
  assert.equal((await post(`/api/sets/${id}/remove`)).status, 200);

  s.school.openSignIn(made);
  const token = await s.signIn(0);
  await s.call('POST', `/api/student/exams/${made}/join`, { token, pc: 'pc-0' });
  s.school.start(made);
  const paper = (await s.call('GET', `/api/student/exams/${made}/paper`, { token, pc: 'pc-0' })).data;
  assert.deepEqual(paper.questions.map((q: any) => q.text), ['The unit of …… is', 'Line one\n\nLine two', 'Third'], 'in the order written, though the set is gone');
  const shown = (n: number, who = token) => s.call('GET', `/api/student/exams/${made}/pictures/${paper.questions[n].id}`, { token: who, pc: 'pc-0' });
  assert.ok(!JSON.stringify(paper).includes(PNG.base64), 'pictures come one at a time');
  assert.deepEqual((await shown(0)).data, PNG);
  assert.equal((await shown(1)).data.code, 'no-picture');
  assert.equal((await shown(0, await s.signIn(2))).data.code, 'not-writing', 'not before joining');
  assert.ok(!/isCorrect|"right"/.test(JSON.stringify(paper)), 'no answers are sent');
  const answers = Object.fromEntries(paper.questions.map((q: any, i: number) => [q.id, q.options[[1, 2, 1][i]].id]));
  await s.call('POST', `/api/student/exams/${made}/answers`, { token, pc: 'pc-0', body: { answers, rev: 1 } });
  s.school.end(made);
  const report = (await s.call('GET', `/api/exams/${made}/questions`, { token: s.teacher })).data;
  assert.deepEqual(report.questions.filter((q: any) => q.image).map((q: any) => q.text), ['The unit of …… is']);
  const seen = (who: string, n: number) => s.call('GET', `/api/exams/${made}/pictures/${paper.questions[n].id}`, { token: who });
  assert.equal((await seen(token, 0)).status, 403);
  assert.equal((await seen(s.teacher, 1)).data.picture, null);
  assert.deepEqual((await seen(s.teacher, 0)).data.picture, PNG, 'teachers see the picture too');
  const [mark] = s.school.results(made) as any[];
  assert.deepEqual([mark.detail.correct, mark.detail.subjects[0].name, mark.detail.subjects[0].total], [2, 'Physics', 3]);
});

test('teachers see only their own questions, and bad ones are refused', async (t) => {
  const at = folder();
  const s = await newSchool({ file: at.file, computers: () => 50 });
  t.after(async () => { await s.stop(); at.remove(); });
  const post = (path: string, body: object = {}, token = s.teacher) => s.call('POST', path, { token, body });
  const good = { text: 'Q', options: ['a', 'b'], right: 0 };
  const { id } = (await post('/api/sets', { title: 'Mine', subject: 'Art' })).data;
  await post(`/api/sets/${id}/questions`, { questions: Array(40).fill(good) });
  await post('/api/staff', { username: 'two', name: 'Two', password: PASSWORD, role: 'teacher' }, s.admin);
  const other = (await s.call('POST', '/api/staff/sign-in', { body: { username: 'two', password: PASSWORD } })).data.token;
  const question = (await s.call('GET', `/api/sets/${id}`, { token: s.admin })).data.questions[0].id;
  assert.deepEqual((await s.call('GET', '/api/sets', { token: other })).data, []);
  assert.equal((await s.call('GET', `/api/questions/${question}/picture`, { token: other })).data.code, 'no-set');
  assert.equal((await s.call('GET', '/api/sets', { token: s.admin })).data[0].owner, 'Teacher');
  for (const [path, body] of [[`/api/sets/${id}/questions`, { questions: [good] }], [`/api/sets/${id}/remove`, {}], [`/api/questions/${question}`, good], [`/api/questions/${question}/remove`, {}]] as const) {
    assert.equal((await post(path, body, other)).data.code, 'no-set', path);
  }
  const exam = (plan: object, token: string) => post('/api/exams', { title: 'T', classIds: [s.classId], shuffle: true, showResults: 'at-once', plan: { kind: 'own', setIds: [id], ...plan } }, token);
  assert.equal((await exam({}, other)).data.code, 'no-set');
  const some = (await exam({ count: 10 }, s.admin)).data.id;
  assert.equal((s.school.examList() as any[]).find((e) => e.id === some).questions, 10);

  for (const bad of [{ ...good, text: ' ' }, { ...good, options: ['a'] }, { ...good, options: ['a', ''] }, { ...good, right: 2 }, { ...good, image: { type: 'image/svg+xml', base64: 'AAAA' } }, { ...good, image: { type: 'image/png', base64: '"><script>' } }]) {
    assert.match((await post(`/api/sets/${id}/questions`, { questions: [good, bad] })).data.code, /bad-/);
  }
  assert.equal((await s.call('GET', `/api/sets/${id}`, { token: s.teacher })).data.questions.length, 40, 'all or none');
});

test('each subject stays together, even when sets for it are mixed and nothing is shuffled', async (t) => {
  const at = folder();
  const s = await newSchool({ file: at.file, computers: () => 50 });
  t.after(async () => { await s.stop(); at.remove(); });
  const post = (path: string, body: object = {}) => s.call('POST', path, { token: s.teacher, body });
  const setIds = [];
  for (const [n, subject] of ['Art', 'Music', 'art'].entries()) {
    const { id } = (await post('/api/sets', { title: `Set ${n}`, subject })).data;
    await post(`/api/sets/${id}/questions`, { questions: [1, 2].map((q) => ({ text: `${n}.${q}`, options: ['a', 'b'], right: 0 })) });
    setIds.push(id);
  }
  const { id: exam } = (await post('/api/exams', { title: 'T', classIds: [s.classId], shuffle: false, showResults: 'at-once', plan: { kind: 'own', setIds } })).data;
  s.school.openSignIn(exam);
  const token = await s.signIn(0);
  await s.call('POST', `/api/student/exams/${exam}/join`, { token, pc: 'pc-0' });
  s.school.start(exam);
  const { questions } = (await s.call('GET', `/api/student/exams/${exam}/paper`, { token, pc: 'pc-0' })).data;
  assert.deepEqual(questions.map((q: any) => q.text), ['0.1', '0.2', '2.1', '2.2', '1.1', '1.2']);
});
