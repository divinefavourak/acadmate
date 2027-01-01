import assert from 'node:assert/strict';
import { test } from 'node:test';
import { room as r } from '../src/index.ts';

const MIN = 60_000;
const at = (studentId: string, pcId = `pc-${studentId}`) => ({ studentId, pcId });
const open = (expected = ['ada', 'bola', 'chi']) => r.openSignIn(r.newRoom({ examId: 'e', minutes: 60, expected }, 0), 0);
const running = () => r.start(r.signIn(r.signIn(open(), at('ada'), 1), at('bola'), 2), 10 * MIN);

test('nobody gets in before sign-in opens, and nothing can be written before Start', () => {
  const prepared = r.newRoom({ examId: 'e', minutes: 60, expected: ['ada'] }, 0);
  assert.throws(() => r.signIn(prepared, at('ada'), 0), { code: 'not-open' });
  assert.throws(() => r.signIn(prepared, at('stranger'), 0), { code: 'not-open' });
  assert.throws(() => r.start(prepared, 0), { code: 'wrong-phase' });
  const waiting = r.signIn(open(), at('ada'), 1);
  assert.equal(r.canWrite(waiting, at('ada'), 2), false);
  assert.equal(r.timeLeft(waiting, 'ada', 2), null);
  assert.throws(() => r.start(open(), 0), { code: 'nobody' });
  assert.throws(() => r.signIn(open(), at('stranger'), 0), { code: 'not-listed' });
});

test('everyone starts together and ends together', () => {
  const room = running();
  assert.deepEqual(r.missing(room), ['chi']);
  for (const s of ['ada', 'bola']) assert.equal(r.timeLeft(room, s, 20 * MIN), 50 * MIN);
  const done = r.tick(room, 70 * MIN + 400);
  assert.equal(done.phase, 'ended');
  assert.deepEqual([done.seats.ada.submittedBy, done.seats.ada.submittedAt], ['time', 70 * MIN]);
});

test('answers stop at the end even before the next tick', () => {
  assert.equal(r.canWrite(running(), at('ada'), 70 * MIN - 1), true);
  assert.equal(r.canWrite(running(), at('ada'), 70 * MIN), false);
});

test('a latecomer waits for the admin, then finishes with the rest', () => {
  let room = r.signIn(running(), at('chi'), 30 * MIN);
  assert.equal(r.canWrite(room, at('chi'), 31 * MIN), false);
  assert.throws(() => r.submit(room, 'chi', 'student', 31 * MIN), { code: 'waiting' });
  room = r.admit(room, 'chi');
  assert.equal(r.timeLeft(room, 'chi', 40 * MIN), 30 * MIN);
  const more = r.addTime(room, 15, 'chi');
  const after = r.tick(more, 70 * MIN);
  assert.equal(after.phase, 'running');
  assert.equal(after.seats.ada.submittedBy, 'time');
  assert.equal(r.timeLeft(after, 'chi', 70 * MIN), 15 * MIN);
  assert.equal(r.tick(after, 85 * MIN).phase, 'ended');
});

test('someone never let in does not hold the exam open', () => {
  const done = r.tick(r.signIn(running(), at('chi'), 30 * MIN), 70 * MIN);
  assert.equal(done.phase, 'ended');
  assert.equal(done.seats.chi.submittedAt, null);
});

test('a power cut costs no one any time', () => {
  const room = r.tick(running(), 30 * MIN);
  const back = r.recover(room, 55 * MIN);
  assert.equal(back.phase, 'paused');
  assert.equal(r.canWrite(back, at('ada'), 55 * MIN), false);
  assert.equal(r.timeLeft(back, 'ada', 58 * MIN), 40 * MIN);
  assert.equal(r.tick(back, 200 * MIN).phase, 'paused');
  const on = r.resume(back, 60 * MIN);
  assert.equal(r.timeLeft(on, 'ada', 60 * MIN), 40 * MIN);
  assert.equal(on.endsAt, 100 * MIN);
});

test('a broken PC: the admin moves the student and the clock keeps running', () => {
  const room = running();
  assert.throws(() => r.signIn(room, at('ada', 'pc-new'), 20 * MIN), { code: 'other-pc' });
  assert.throws(() => r.moveTo(room, 'ada', 'pc-bola', 0), { code: 'pc-in-use' });
  const moved = r.moveTo(room, 'ada', 'pc-new', 0);
  assert.equal(r.canWrite(moved, at('ada', 'pc-new'), 20 * MIN), true);
  assert.equal(r.canWrite(moved, at('ada'), 20 * MIN), false);
  assert.equal(r.timeLeft(moved, 'ada', 20 * MIN), 50 * MIN);
});

test('two students cannot share a PC, but one may follow another who has finished', () => {
  const room = running();
  assert.throws(() => r.signIn(room, at('chi', 'pc-ada'), 20 * MIN), { code: 'pc-in-use' });
  assert.ok(r.signIn(r.submit(room, 'ada', 'student', 20 * MIN), at('chi', 'pc-ada'), 21 * MIN).seats.chi);
});

test('submitting is final, and the exam ends when everyone listed is done', () => {
  let room = r.submit(running(), 'ada', 'student', 20 * MIN);
  assert.throws(() => r.submit(room, 'ada', 'student', 21 * MIN), { code: 'submitted' });
  assert.throws(() => r.signIn(room, at('ada'), 21 * MIN), { code: 'submitted' });
  room = r.submit(room, 'bola', 'admin', 22 * MIN);
  assert.equal(room.phase, 'running', 'chi may still come');
  room = r.admit(r.signIn(room, at('chi'), 23 * MIN), 'chi');
  assert.equal(r.submit(room, 'chi', 'student', 30 * MIN).phase, 'ended');
});

test('ending early hands in every script', () => {
  const done = r.endNow(r.pause(running(), 20 * MIN), 25 * MIN);
  assert.deepEqual([done.phase, done.seats.ada.submittedBy, done.seats.bola.submittedBy], ['ended', 'admin', 'admin']);
});

test('the computer limit never interrupts an exam', () => {
  const room = running();
  const full = new Set(['x', 'y']);
  const who = (studentId: string, address: string) => ({ studentId, address });
  assert.equal(r.seatAllowed(who('chi', 'z'), full, 2, room), false);
  assert.equal(r.seatAllowed(who('chi', 'x'), full, 2, null), true);
  assert.equal(r.seatAllowed(who('ada', 'z'), full, 2, room), true);
  assert.equal(r.seatAllowed(who('ada', 'z'), full, 2, r.submit(room, 'ada', 'student', 20 * MIN)), false);
});

test('silly lengths are refused', () => {
  for (const minutes of [0, -5, NaN, Infinity, 1e308, 601, '5' as never, undefined as never]) {
    assert.throws(() => r.addTime(running(), minutes), { code: 'bad-length' });
    assert.throws(() => r.newRoom({ examId: 'e', minutes, expected: [] }, 0), { code: 'bad-length' });
  }
});

test('a student id such as "constructor" is just an id', () => {
  assert.deepEqual(r.missing(open(['constructor'])), ['constructor']);
  assert.ok(r.signIn(open(['constructor']), at('constructor'), 1).seats.constructor);
});

test('a saved room reads back the same', () => {
  const room = running();
  assert.deepEqual(JSON.parse(JSON.stringify(room)), room);
});
