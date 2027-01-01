import assert from 'node:assert/strict';
import { test } from 'node:test';
import { belongsTo, drawMixed, drawMock, drawPractice, forStudent, latestTime, mark, orderFor, seeded, shuffleOptions, type PackQuestion, type QuestionMeta } from '../src/index.ts';

const make = (subjectId: string, n: number, examType: string | null = 'JAMB', more: Partial<QuestionMeta> = {}): QuestionMeta[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${subjectId}-${examType}-${more.proseTextId ?? ''}${i}`, subjectId, topicId: null, proseTextId: null, examType, year: 2024, ...more }));
const bank = [
  ...make('eng', 50), ...make('eng', 15, 'JAMB', { proseTextId: 'novel' }), ...make('mth', 60), ...make('phy', 45, null), ...make('chm', 12),
  ...make('mth', 50, 'WAEC'), ...make('mth', 50, 'NECO'), ...make('mth', 50, 'POST_UTME'), ...make('eng', 50, 'WAEC'),
];
const by = new Map(bank.map((q) => [q.id, q]));

test('a mock is 30 English, 10 novel and 40 a subject, in order, JAMB only', () => {
  const { questionIds, minutes } = drawMock({ englishId: 'eng', subjectIds: ['mth', 'phy', 'chm'], proseTextId: 'novel' }, bank, seeded(1));
  const qs = questionIds.map((id) => by.get(id)!);
  assert.equal(minutes, 120);
  assert.equal(new Set(questionIds).size, 30 + 10 + 40 + 40 + 12);
  assert.ok(qs.slice(0, 30).every((q) => q.subjectId === 'eng' && !q.proseTextId));
  assert.ok(qs.slice(30, 40).every((q) => q.proseTextId === 'novel'));
  assert.deepEqual([...new Set(qs.map((q) => q.subjectId))], ['eng', 'mth', 'phy', 'chm']);
  assert.ok(qs.every((q) => belongsTo('JAMB', q)));
});

test('a mock picks a novel itself unless told not to', () => {
  const more = [...bank, ...make('eng', 15, 'JAMB', { proseTextId: 'other' }), ...make('eng', 15, 'WAEC', { proseTextId: 'waec' })];
  const prose = (proseTextId?: string | null, seed = 1) => {
    const ids = new Set(drawMock({ englishId: 'eng', subjectIds: ['mth', 'phy', 'chm'], proseTextId }, more, seeded(seed)).questionIds);
    return more.filter((q) => ids.has(q.id) && q.proseTextId).map((q) => q.proseTextId);
  };
  const picked = Array.from({ length: 20 }, (_, seed) => prose(undefined, seed));
  assert.ok(picked.every((p) => p.length === 10 && new Set(p).size === 1));
  assert.deepEqual([...new Set(picked.flat())].sort(), ['novel', 'other']);
  assert.equal(prose(null).length, 0);
});

test('a mock needs three different subjects and not English', () => {
  assert.throws(() => drawMock({ englishId: 'eng', subjectIds: ['eng', 'mth', 'phy'] }, bank), { code: 'english-included' });
  assert.throws(() => drawMock({ englishId: 'eng', subjectIds: ['mth', 'mth', 'phy'] }, bank), { code: 'three-subjects' });
});

test('practice keeps each exam to its own questions', () => {
  for (const exam of ['JAMB', 'WAEC', 'NECO'] as const) {
    const p = drawPractice({ exam, subjectId: 'mth', count: 20 }, bank);
    assert.equal(p.questionIds.length, 20);
    assert.ok(p.questionIds.every((id) => by.get(id)!.examType === exam));
  }
  assert.equal(drawPractice({ exam: 'JAMB', subjectId: 'chm', count: 40 }, bank).minutes, 9);
  assert.throws(() => drawPractice({ exam: 'NECO', subjectId: 'chm', count: 5 }, bank), { code: 'no-questions' });
  assert.throws(() => drawPractice({ exam: 'JAMB', subjectId: 'mth', year: 1999, count: 5 }, bank), { code: 'no-questions' });
});

test('a mixed paper tops up a thin subject and stays grouped by subject', () => {
  const p = drawMixed({ exam: 'JAMB', parts: ['chm', 'mth', 'phy'].map((subjectId) => ({ subjectId, weight: 1 })), count: 60 }, bank, seeded(3));
  assert.equal(new Set(p.questionIds).size, 60);
  const order = p.questionIds.map((id) => by.get(id)!.subjectId);
  assert.equal(order.filter((s, i) => s !== order[i - 1]).length, 3);
  assert.equal(order.filter((s) => s === 'chm').length, 12);
});

const question: PackQuestion = {
  id: 'q1', text: 'Pick', image: null, year: 2024, school: null, examType: 'JAMB', difficulty: 'EASY', topicId: null, proseTextId: null, explanation: 'Because B',
  options: ['one', 'two', 'three', 'four'].map((text, i) => ({ id: `o${i}`, label: 'ABCD'[i], text, isCorrect: i === 1 })),
};

test('a student PC is never sent the answer', () => {
  for (const seed of [null, 'exam:student']) {
    const sent = JSON.stringify(forStudent({ ...question, newSecret: 'answer' } as PackQuestion, seed));
    assert.doesNotMatch(sent, /isCorrect|Because|explanation|newSecret/);
  }
});

test('options shuffle the same way after a restart, and keep A to D in order', () => {
  const a = forStudent(question, 'x:1');
  assert.deepEqual(a, forStudent(question, 'x:1'));
  assert.equal(a.options.map((o) => o.label).join(''), 'ABCD');
  assert.ok(Array.from({ length: 20 }, (_, i) => forStudent(question, `x:${i}`).options[0].id).some((id) => id !== 'o0'));
});

test('options that point at each other stay put', () => {
  for (const text of ['All of the above', 'None of these', 'Both A and C', 'A, B', 'option B only']) {
    const options = [...question.options.slice(0, 3), { ...question.options[3], text }];
    for (let seed = 0; seed < 20; seed++) assert.equal(shuffleOptions(options, seed), options, text);
  }
});

test('each student has their own order inside each subject', () => {
  const qs = ['a', 'a', 'a', 'a', 'a', 'b', 'b', 'b', 'b'].map((subjectId, i) => ({ id: `${subjectId}${i}`, subjectId }));
  const one = orderFor(qs, 'e:1');
  assert.deepEqual(one, orderFor(qs, 'e:1'));
  assert.notDeepEqual(one, orderFor(qs, 'e:2'));
  assert.ok(one.slice(0, 5).every((id) => id[0] === 'a'));
});

test('an answer that is not one of the options counts as unanswered', () => {
  const asked = [{ id: 'q', subject: { id: 's', name: 'S' }, topic: null, year: null, options: [{ id: 'a', isCorrect: true }] }];
  assert.equal(mark(asked, { q: 'made-up' }).unanswered, 1);
  assert.equal(mark([], {}).score, 0);
});

test('setting the clock back does not help', () => {
  assert.equal(latestTime(100, 500), 500);
  assert.equal(latestTime(600, 500), 600);
});
