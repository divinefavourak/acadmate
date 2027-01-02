import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folder, newSchool } from './helpers.ts';

test('reports on a class, a student and each question, from finished exams only', async (t) => {
  const at = folder();
  const s = await newSchool({ file: at.file, computers: () => 50 });
  t.after(async () => { await s.stop(); at.remove(); });
  const get = (path: string, token = s.teacher) => s.call('GET', path, { token });
  const tokens = [await s.signIn(0), await s.signIn(1)];
  // Student 0 gets everything right, and student 1 answers half, all wrong.
  const sit = async () => {
    const exam = await s.makeExam();
    s.school.openSignIn(exam);
    for (const [i, token] of tokens.entries()) await s.call('POST', `/api/student/exams/${exam}/join`, { token, pc: `pc-${i}` });
    s.school.start(exam);
    for (const [i, token] of tokens.entries()) {
      const { questions } = (await s.call('GET', `/api/student/exams/${exam}/paper`, { token, pc: `pc-${i}` })).data;
      const pick = (q: any) => q.options.find((o: any) => o.text.startsWith(i ? 'Option A' : 'Option B')).id;
      const answers = Object.fromEntries(questions.slice(0, i ? 10 : 20).map((q: any) => [q.id, pick(q)]));
      assert.equal((await s.call('POST', `/api/student/exams/${exam}/answers`, { token, pc: `pc-${i}`, body: { answers, rev: 1 } })).status, 200);
    }
    return exam;
  };
  const first = await sit();
  assert.equal((await get(`/api/exams/${first}/questions`)).data.code, 'wrong-phase');
  assert.equal((await get(`/api/exams/${first}/pictures/mth-JAMB-0`)).data.code, 'wrong-phase');
  for (const i of [0, 1]) s.school.submitFor(first, s.people[i].id);
  s.school.end(first);
  const second = await sit();
  s.school.submitFor(second, s.people[0].id);

  const c = (await get(`/api/reports/class/${s.classId}`)).data;
  assert.deepEqual(c.exams.map((e: any) => [e.id, e.sat, e.average]), [[first, 2, 50]], 'one still going is left out');
  assert.deepEqual(c.students.map((p: any) => [p.exams, p.average]), [[1, 100], [1, 0], [0, null]]);
  assert.deepEqual(c.subjects, [{ name: 'MTH', correct: 10, total: 20 }, { name: 'PHY', correct: 10, total: 20 }]);

  const one = (await get(`/api/reports/student/${s.people[1].id}`)).data;
  assert.deepEqual([one.average, one.exams[0].position, one.exams[0].of], [0, 2, 2]);
  assert.deepEqual(one.weakTopics.map((w: any) => [w.correct, w.total]), [[0, 10], [0, 10]]);
  assert.deepEqual((await get(`/api/reports/student/${s.people[0].id}`)).data.weakTopics, []);

  const { sat, questions } = (await get(`/api/exams/${first}/questions`)).data;
  assert.deepEqual([sat, questions.length, questions.filter((q: any) => q.unanswered === 1).length], [2, 20, 10]);
  for (const q of questions) assert.equal(q.correct + q.unanswered + q.options[0].chosen, 2);

  assert.equal((await get(`/api/reports/class/${s.classId}`, tokens[0])).status, 403, 'not for students');
  assert.equal((await get('/api/reports/class/none')).data.code, 'no-class');
});
