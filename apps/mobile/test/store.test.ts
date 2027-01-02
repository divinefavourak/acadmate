import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Attempt } from '../../core/src/personal.ts';
import type { Files } from '../src/files.ts';
import { fileStore } from '../src/store.ts';

/** Files in memory, which can fail or stop halfway like a phone that is full or dies. */
function phone() {
  const disk = new Map<string, string>();
  const p = {
    disk, full: false, diesBeforeMove: false,
    files: {
      read: async (path) => disk.get(path) ?? null,
      write: async (path, data) => {
        if (p.full) { disk.set(path, data.slice(0, 5)); throw new Error('no space'); }
        disk.set(path, data);
      },
      move: async (from, to) => {
        if (p.diesBeforeMove) throw new Error('died');
        disk.set(to, disk.get(from)!);
        disk.delete(from);
      },
      list: async (folder) => [...disk.keys()].filter((k) => k.startsWith(`${folder}/`)).map((k) => k.slice(folder.length + 1)),
    } satisfies Files,
  };
  return p;
}
const attempt = (id: string, more: Partial<Attempt> = {}): Attempt => ({
  id, userId: 'ada', kind: 'timed', title: 'Maths', questions: 1, startedAt: 1, limitMs: 60_000, usedMs: 0, submittedAt: null, result: null,
  paper: [{ id: 'q1', text: 'One?' }] as never, answers: {}, rev: 0, ...more,
});
const pack = (fill: number, packId: string) => ({ subjectId: 'mth', packId, kind: 'FULL' as const, data: new Uint8Array(100_000).fill(fill), key: new Uint8Array(32).fill(7) });

test('everything is there after the app is closed', async () => {
  const p = phone();
  const a = await fileStore(p.files);
  await a.set('token', 'abc');
  await a.putPack(pack(1, 'one'));
  await a.addAttempt(attempt('x'));
  await a.addAttempt(attempt('y', { userId: 'bola' }));
  await a.saveAttempt(attempt('x', { answers: { q1: 'B' }, usedMs: 500, rev: 3 }));

  const b = await fileStore(p.files);
  assert.equal(await b.get('token'), 'abc');
  assert.equal(await b.get('missing'), null);
  assert.deepEqual(await b.packs(), [pack(1, 'one')]);
  assert.deepEqual(await b.attempt('x'), attempt('x', { answers: { q1: 'B' }, usedMs: 500, rev: 3 }));
  assert.deepEqual((await b.attempts('ada')).map((x) => x.id), ['x']);
  assert.ok(!('answers' in (await b.attempts('ada'))[0]));
  assert.equal(await b.attempt('nothing'), null);
});

test('a full phone keeps what was there before', async () => {
  const p = phone();
  const a = await fileStore(p.files);
  await a.set('token', 'abc');
  await a.putPack(pack(1, 'one'));
  await a.addAttempt(attempt('x', { answers: { q1: 'A' } }));
  p.full = true;
  await assert.rejects(a.set('token', 'new'));
  await assert.rejects(a.putPack(pack(2, 'two')));
  await assert.rejects(a.saveAttempt(attempt('x', { answers: { q1: 'B' } })));
  assert.equal(await a.get('token'), 'abc');
  for (const store of [a, await fileStore(p.files)]) {
    assert.equal(await store.get('token'), 'abc');
    assert.deepEqual(await store.packs(), [pack(1, 'one')]);
    assert.deepEqual((await store.attempt('x'))!.answers, { q1: 'A' });
  }
  p.full = false;
  await a.putPack(pack(2, 'two'));
  await a.putPack(pack(3, 'three'));
  assert.deepEqual(await (await fileStore(p.files)).packs(), [pack(3, 'three')]);
});

test('a phone that dies between the two steps of a first save still has it', async () => {
  const p = phone();
  const a = await fileStore(p.files);
  p.diesBeforeMove = true;
  await assert.rejects(a.set('token', 'abc'));
  assert.equal(await (await fileStore(p.files)).get('token'), 'abc');
});

test('what was saved that way outlives a full phone too', async () => {
  const p = phone();
  const a = await fileStore(p.files);
  await a.addAttempt(attempt('x'));
  p.disk.delete('attempts/x.json');
  p.diesBeforeMove = true;
  await assert.rejects(a.saveAttempt(attempt('x', { answers: { q1: 'A' } })));
  p.diesBeforeMove = false;

  const b = await fileStore(p.files);
  p.full = true;
  await assert.rejects(b.saveAttempt(attempt('x', { answers: { q1: 'B' } })));
  p.full = false;
  const c = await fileStore(p.files);
  assert.deepEqual((await c.attempt('x'))?.answers, { q1: 'A' });
  await c.saveAttempt(attempt('x', { answers: { q1: 'C' } }));
  assert.deepEqual((await (await fileStore(p.files)).attempt('x'))?.answers, { q1: 'C' });
});

test('what the engine changes reaches the phone only when it is saved', async () => {
  const a = await fileStore(phone().files);
  const mine = attempt('x');
  await a.addAttempt(mine);
  mine.answers.q1 = 'B';
  (await a.attempt('x'))!.answers.q1 = 'C';
  assert.deepEqual((await a.attempt('x'))!.answers, {});
  // Quick taps are saved in order.
  await Promise.all(['A', 'B', 'C', 'D'].map((q1) => a.saveAttempt(attempt('x', { answers: { q1 } }))));
  assert.deepEqual((await a.attempt('x'))!.answers, { q1: 'D' });
});
