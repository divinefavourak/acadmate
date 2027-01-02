import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSecret, hashSecret } from '../server/secrets.ts';
import { folder, newSchool } from './helpers.ts';

test('imports a school list, moves students up, and keeps their PINs', async (t) => {
  const at = folder();
  const s = await newSchool({ file: at.file, computers: () => 50 });
  t.after(async () => { await s.stop(); at.remove(); });
  const send = (students: object[], check = false, token = s.admin) => s.call('POST', '/api/students/import', { token, body: { students, check } });
  const list = [
    { admissionNo: 'ss3/0', name: 'Student 0', className: 'ss3 a' },
    { admissionNo: 'SS3/1', name: 'Student One', className: 'Left 2027' },
    { admissionNo: 'N/1', name: 'New  Person', className: 'left 2027' },
  ];
  const expected = { added: 1, changed: 1, same: 1, newClasses: ['Left 2027'] };
  assert.deepEqual((await send(list, true)).data, { ...expected, slips: [] });
  assert.equal(s.school.classes().length, 1, 'checking changes nothing');

  const { data } = await send(list);
  const [slip] = data.slips;
  assert.deepEqual({ ...data, slips: 1 }, { ...expected, slips: 1 });
  assert.deepEqual([slip.name, slip.class, slip.pin.length], ['New Person', 'Left 2027', 6], 'spelt one way');
  assert.deepEqual(s.school.classes().map((c: any) => [c.name, c.students]), [['Left 2027', 2], ['SS3 A', 2]]);
  for (const who of [s.people[1], slip]) {
    assert.equal((await s.call('POST', '/api/student/sign-in', { body: { admissionNo: who.admissionNo, pin: who.pin } })).status, 200);
  }
  assert.deepEqual((await send(list)).data, { added: 0, changed: 0, same: 3, newClasses: [], slips: [] });

  const long = Array.from({ length: 5000 }, (_, i) => ({ admissionNo: `${i}`.padStart(40, '0'), name: 'Adá '.repeat(30).trim(), className: 'C'.repeat(60) }));
  assert.equal((await send(long, true)).data.added, 5000, 'the longest list allowed fits in one request');
  assert.equal((await send(list, false, s.teacher)).status, 403);
  assert.equal((await send([list[0], { ...list[0], admissionNo: 'SS3/0' }])).data.code, 'bad-list');
  assert.equal((await send([list[0], { admissionNo: 'X', name: '', className: 'Z' }])).data.code, 'bad-text');
  assert.equal(s.school.classes().length, 2, 'all or nothing');
});

test('PINs made before they were quicker to check still work', async () => {
  for (const stored of [await hashSecret('123456'), await hashSecret('123456', 4096)]) {
    assert.deepEqual([await checkSecret('123456', stored), await checkSecret('123457', stored)], [true, false]);
  }
});

test('students moved by an import during an exam keep their names in the live view', async (t) => {
  const at = folder();
  const s = await newSchool({ file: at.file, computers: () => 50 });
  t.after(async () => { await s.stop(); at.remove(); });
  const exam = await s.makeExam();
  s.school.openSignIn(exam);
  await s.school.importStudents(s.people.map((p, i) => ({ admissionNo: p.admissionNo, name: `Moved ${i}`, className: 'SS4' })), false);
  assert.deepEqual(s.school.live(exam).students.map((x) => x.name).sort(), ['Moved 0', 'Moved 1', 'Moved 2']);
});
