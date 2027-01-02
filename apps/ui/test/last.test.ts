import assert from 'node:assert/strict';
import { test } from 'node:test';
import { delivered } from '../src/student/last.ts';

const now = async () => {};
const failing = (code: string, times = Infinity) => {
  const send = async () => { send.tries++; if (send.tries <= times) throw Object.assign(new Error(code), { code }); };
  send.tries = 0;
  return send;
};

test('answers that never got through are kept for another try', async () => {
  const send = failing('offline');
  assert.equal(await delivered(send, now), false);
  assert.equal(send.tries, 3);
});

test('a later try can still deliver them', async () => {
  const send = failing('offline', 4);
  assert.equal(await delivered(send, now), false);
  assert.equal(await delivered(send, now), true);
});

test('a final no is not asked again', async () => {
  const send = failing('not-writing');
  assert.equal(await delivered(send, now), true);
  assert.equal(send.tries, 1);
});
