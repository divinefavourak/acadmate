import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readList } from '../src/staff/list.ts';
import { press, START } from '../src/student/calc.ts';

const sum = (keys: string) => [...keys].reduce(press, START).now;

test('the calculator works from left to right', () => {
  assert.equal(sum('2+3×4='), '20');
  assert.equal(sum('9+16√+1='), '14');
  assert.equal(sum('5+−3='), '2');
  assert.equal(sum('.1+.2='), '0.3');
  assert.equal(sum('12⌫×3='), '3');
  assert.equal(sum('7=8'), '8');
});

test('dividing by zero shows an error and the next number starts again', () => {
  assert.equal(sum('1÷0='), 'Error');
  assert.equal(sum('1÷0=+'), 'Error');
  assert.equal(sum('1÷0=5+1='), '6');
  assert.equal(sum('1÷0=C'), '0');
});

test('reads a student list typed with commas or pasted from Excel', () => {
  assert.deepEqual(readList('SS3/001, Ada Obi\r\n\nSS3/002\tBola Ade\nSS3/003, Okafor, Chidi'), [
    { admissionNo: 'SS3/001', name: 'Ada Obi' },
    { admissionNo: 'SS3/002', name: 'Bola Ade' },
    { admissionNo: 'SS3/003', name: 'Okafor Chidi' },
  ]);
  assert.throws(() => readList('SS3/001, Ada\nBola'), /Line 2/);
});
