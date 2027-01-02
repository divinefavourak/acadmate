import assert from 'node:assert/strict';
import { test } from 'node:test';
import { subjectsOf } from '../src/student/subjects.ts';

test('finds where each subject starts and ends', () => {
  const of = (...ids: string[]) => subjectsOf(ids.map((id) => ({ subject: { id, name: id.toUpperCase() } })));
  assert.deepEqual(of('eng', 'eng', 'mth'), [{ id: 'eng', name: 'ENG', from: 0, to: 2 }, { id: 'mth', name: 'MTH', from: 2, to: 3 }]);
  assert.equal(of('phy', 'phy').length, 1);
});
