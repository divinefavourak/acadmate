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
  assert.deepEqual(readPaper('1. Explain osmosis.\n2. Pick one\nA. x\nC. z').problems, ['Question 1 has fewer than 2 options.', 'Question 2 has fewer than 2 options.']);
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
