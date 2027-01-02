import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BLANK_SHEET, questionsFrom, readPaper } from '../src/staff/read-questions.ts';

const q = (text: string, options: string[], right: number | null) => ({ text, options, right });

test('reads a typed paper with an answer under each question', () => {
  assert.deepEqual(readPaper(`1. What is 2 + 2?
A. 3
B. 4
C. 5
D. 6
Answer: B

2) Which of these is a noun
in the sentence?
(a) run
(b) table
(c) quickly
Ans. b`), { problems: [], questions: [q('What is 2 + 2?', ['3', '4', '5', '6'], 1), q('Which of these is a noun\nin the sentence?', ['run', 'table', 'quickly'], 1)] });
});

test('reads options on one line, stars, and a list of answers at the end', () => {
  const { questions, problems } = readPaper(`SECTION A
1. Vitamin A. helps the eye. True? A. Yes B. No
2. The unit of force is the\tA. joule\tB. *newton\tC. watt\tD. pascal
3. The density of water is
A) 1 g/cm3   B) 2 g/cm3
C) 3 g/cm3   D) 4 g/cm3

ANSWERS
1. A  2. B
3 - A`);
  assert.deepEqual(problems, []);
  assert.deepEqual(questions, [
    q('SECTION A\nVitamin A. helps the eye. True?', ['Yes', 'No'], 0),
    q('The unit of force is the', ['joule', 'newton', 'watt', 'pascal'], 1),
    q('The density of water is', ['1 g/cm3', '2 g/cm3', '3 g/cm3', '4 g/cm3'], 0),
  ]);
});

test('keeps an introduction with its question, and a long option together', () => {
  const { questions } = readPaper(`1. First?
A. one
B. two
C. three
D. four

Use the table below for question 2.
Mass  Force
2. Second?
A. an option that
goes on
B. short`);
  assert.deepEqual(questions, [
    q('First?', ['one', 'two', 'three', 'four'], null),
    q('Use the table below for question 2.\nMass  Force\nSecond?', ['an option that goes on', 'short'], null),
  ]);
});

test('numbers and letters inside the text are left alone', () => {
  const { questions } = readPaper('1. In 1960. Nigeria became free. Who led it?\nA. A. T. Balewa\nB. Nnamdi Azikiwe\nAnswer: A');
  assert.deepEqual(questions, [q('In 1960. Nigeria became free. Who led it?', ['A. T. Balewa', 'Nnamdi Azikiwe'], 0)]);
});

test('says which questions need a look', () => {
  assert.deepEqual(readPaper('1. Explain osmosis.\n2. Pick one\nA. x\nC. z').problems, ['Question 1 has fewer than 2 options.', 'Question 2 has nothing for option B.']);
  for (const options of ['A. w\nB. x\nD. z', 'A. w   B. x   D. z', 'a) w\nb) x\nd) z']) {
    const { questions, problems } = readPaper(`1. Pick one\n${options}\nAnswer: D`);
    assert.deepEqual([questions[0].options, questions[0].right, problems], [['w', 'x', '', 'z'], 3, ['Question 1 has nothing for option C.']], options);
  }
  // A long option that runs on to a line starting with initials, or "e.g.".
  assert.deepEqual(readPaper('1. Who?\nA. Sons and Lovers by\nD. H. Lawrence\nB. fruit\ne.g. mango\nAnswer: A').questions[0].options, ['Sons and Lovers by D. H. Lawrence', 'fruit e.g. mango']);
  assert.deepEqual(readPaper('just some words'), { questions: [], problems: [] });
});

test('reads the blank sheet it hands out, and answers given as text', () => {
  const sheet = questionsFrom(BLANK_SHEET);
  assert.deepEqual([sheet.problems, sheet.questions.map((x) => [x.options.length, x.right])], [[], [[4, 1], [4, 1]]]);
  assert.deepEqual(questionsFrom([['No', 'Question', 'Option A', 'Option B', 'Correct answer'], ['1', 'Who?', 'Ada', 'Bola', 'bola'], ['2', 'What?', 'x', 'y', '']]).questions, [q('Who?', ['Ada', 'Bola'], 1), q('What?', ['x', 'y'], null)]);
  assert.match(questionsFrom([['a', 'b']]).problems[0], /first row/);
});

test('a sheet that skips a letter is refused, not marked wrongly', () => {
  const { questions, problems } = questionsFrom([['Question', 'B', 'C', 'Answer'], ['Q', 'yes', 'no', 'B']]);
  assert.match(problems[0], /nothing for option A/);
  assert.equal(questions[0].right, 1);
  assert.deepEqual(questionsFrom([['Question', 'C', 'A', 'B', 'Answer'], ['Q', 'c', 'a', 'b', 'C']]), { questions: [{ text: 'Q', options: ['a', 'b', 'c'], right: 2 }], problems: [] });
});

test('an answer or its explanation never ends up in the next question', () => {
  const options = 'A. joule\nB. newton\nC. watt\nD. pascal\n';
  const next = '2. Next one?\nA. w\nB. x\nAnswer: A';
  for (const answer of ['Answer: B. newton', 'Ans: B (newton)', 'Answer: newton', 'ANSWER - B', 'Correct option: B', 'The correct answer is: B newton', 'Answer: B\nExplanation: F = ma.\nIt is named after Newton.']) {
    const { questions, problems } = readPaper(`1. Unit of force?\n${options}${answer}\n${next}`);
    assert.deepEqual(problems, [], answer);
    assert.deepEqual(questions.map((q) => [q.text, q.right]), [['Unit of force?', 1], ['Next one?', 0]], answer);
  }
  for (const answer of ['A and C', 'A, C', 'A or B', 'A & D']) assert.equal(readPaper(`1. Unit?\n${options}Answer: ${answer}\n${next}`).questions[0].right, null, answer);
  const plain = readPaper('Unit?\nA. x\nB. y\nAnswer: B\nExplanation: because.\nMore.\n\nNext one?\nA. w\nB. z\nAnswer: A').questions;
  assert.deepEqual(plain.map((q) => [q.text, q.right]), [['Unit?', 1], ['Next one?', 0]]);
  // Not understood: left for the teacher to choose, but still not shown.
  assert.deepEqual(readPaper(`1. Unit?\n${options}Answer: a vector\n${next}`).questions.map((q) => [q.text, q.right]), [['Unit?', null], ['Next one?', 0]]);
  // An introduction to the next question still belongs to it.
  assert.match(readPaper(`1. Unit?\n${options}Answer: B\n\nUse the passage below.\n${next}`).questions[1].text, /^Use the passage/);
});

test('a line that starts with a decimal is not a new question', () => {
  const { questions } = readPaper('1. A block has a mass of\n3.5 kg. Its weight is\nA. 35 N\nB. 3 N\nAnswer: A');
  assert.deepEqual(questions, [{ text: 'A block has a mass of\n3.5 kg. Its weight is', options: ['35 N', '3 N'], right: 0 }]);
  // Unless it is the next question, typed without a space.
  const close = readPaper('1.2x = 4. Find x.\nA. 2\nB. 4\nAnswer: A\n2.5x = 10. Find x.\nA. 2\nB. 5\nAnswer: A').questions;
  assert.deepEqual(close.map((q) => q.text), ['2x = 4. Find x.', '5x = 10. Find x.']);
});
