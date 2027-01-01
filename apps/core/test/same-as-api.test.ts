// Runs the API's own source next to this copy, so the two can't drift apart.
import assert from 'node:assert/strict';
import { createPublicKey, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import * as apiLicence from '../../../acadmate-api/src/modules/licences/licence-file.ts';
import * as apiPack from '../../../acadmate-api/src/modules/packs/pack-file.ts';
import * as core from '../src/index.ts';

const api = '../../../acadmate-api/src/modules/';
/** The named functions or classes from a file that can't be imported here because it uses Nest. */
async function pull(file: string, ...names: string[]) {
  const source = readFileSync(new URL(api + file, import.meta.url), 'utf8').replace(/\r/g, '');
  const parts = names.map((name) => {
    const found = source.match(new RegExp(`^(?:export )?(?:(?:function|class) ${name}\\b[\\s\\S]*?\\n}|const ${name} =[\\s\\S]*?;)$`, 'm'));
    assert.ok(found, `${name} is no longer in ${file}`);
    return found[0].replace(/^export /, '');
  });
  const code = stripTypeScriptTypes(`${parts.join('\n')}\nexport { ${names.join(', ')} };`);
  return import(`data:text/javascript,${encodeURIComponent(code)}`);
}

test('marking', async () => {
  const { ScoringService } = await pull('exams/scoring.service.ts', 'ScoringService');
  const random = core.seeded(7);
  for (let round = 0; round < 200; round++) {
    const questions = Array.from({ length: Math.floor(random() * 30) }, (_, i) => {
      const s = Math.floor(random() * 4), t = Math.floor(random() * 6);
      return {
        id: `q${i}`, subject: { id: `s${s}`, name: `S${s}` }, topic: t ? { id: `t${t}`, name: `T${t}` } : null,
        year: random() < 0.3 ? null : 2020 + Math.floor(random() * 4),
        options: [{ id: 'a', isCorrect: true }, { id: 'b', isCorrect: false }],
      };
    });
    const answers: Record<string, string> = {};
    for (const q of questions) if (random() < 0.8) answers[q.id] = random() < 0.5 ? 'a' : 'b';
    const theirs = new ScoringService().computeScore(
      Object.entries(answers).map(([questionId, o]) => ({ questionId, isCorrect: o === 'a' })), questions.length,
      questions.map((q) => ({ questionId: q.id, question: { subjectId: q.subject.id, topicId: q.topic?.id ?? null, year: q.year, subject: q.subject, topic: q.topic } })),
    );
    const mine = core.mark(questions, answers);
    assert.deepEqual(
      { correct: mine.correct, incorrect: mine.incorrect, unanswered: mine.unanswered, score: mine.score, subjectBreakdown: mine.subjects, topicBreakdown: mine.topics, yearBreakdown: mine.years },
      theirs,
    );
  }
});

test('mock sizes, pace and sharing out', async () => {
  const f = await pull('exams/exam-factory.service.ts', 'UTME_ENGLISH_QUESTIONS', 'UTME_PROSE_QUESTIONS', 'UTME_SUBJECT_QUESTIONS', 'UTME_DURATION_MINUTES', 'SECONDS_PER_QUESTION', 'pacedMinutes', 'allocateBucketLimits');
  assert.deepEqual([core.MOCK.english, core.MOCK.prose, core.MOCK.perSubject, core.MOCK.minutes], [f.UTME_ENGLISH_QUESTIONS, f.UTME_PROSE_QUESTIONS, f.UTME_SUBJECT_QUESTIONS, f.UTME_DURATION_MINUTES]);
  for (let n = 1; n <= 200; n++) assert.equal(core.pacedMinutes(n), f.pacedMinutes(n));
  const parts = [3, 1, 1, 2].map((weight, i) => ({ subjectId: `s${i}`, weight }));
  for (let n = 0; n <= 100; n++) assert.deepEqual(core.share(parts, n), f.allocateBucketLimits(parts, n));
});

test('seeded order', async () => {
  const { seededShuffle } = await pull('mock-exam/mock-exam.service.ts', 'mulberry32', 'seededShuffle');
  const list = Array.from({ length: 60 }, (_, i) => i);
  for (const seed of [0, 1, 99, 2 ** 31, 2 ** 32 - 1]) assert.deepEqual(core.shuffle(list, core.seeded(seed)), seededShuffle(list, seed));
});

test('licences and passes', async () => {
  const pair = apiLicence.newKeyPair(), other = apiLicence.newKeyPair();
  const key = apiLicence.loadPrivateKey(pair.privateKey);
  const licence = { licenceId: 'l', activationId: 'a', school: 'Ọ̀yọ́ Model College', computers: 40, machineId: 'pc', startsAt: '2027-01-01T00:00:00Z', endsAt: '2028-01-01T00:00:00Z', graceDays: 14, issuedAt: '2027-01-01T00:00:00Z' };
  const file = apiLicence.signLicence(licence, key);
  assert.deepEqual(await core.readLicence(file, pair.publicKey), licence);
  assert.ok(createPublicKey(key));
  assert.equal(await core.readLicence(file, other.publicKey), null);
  assert.equal(await core.readPass(file, pair.publicKey), null);
  const [head, , sig] = file.split('.');
  const more = Buffer.from(JSON.stringify({ ...licence, computers: 400 })).toString('base64url');
  assert.equal(await core.readLicence(`${head}.${more}.${sig}`, pair.publicKey), null);
  assert.equal(await core.readLicence('ACL1.%%%.%%%', pair.publicKey), null);
  for (const pc of ['pc', 'other']) for (const day of ['2026-12-31', '2027-01-01', '2027-12-31', '2028-01-01', '2028-01-14', '2028-01-15', '2029-01-01']) {
    assert.equal(core.licenceStatus(licence, pc, Date.parse(day)), apiLicence.licenceStatus(licence, pc, new Date(day)), `${pc} ${day}`);
  }
  const pass = { deviceId: 'd', userId: 'u', name: null, plan: 'PREMIUM' as const, premiumUntil: '2027-02-01T00:00:00Z', issuedAt: '2027-01-01T00:00:00Z', validUntil: '2027-03-01T00:00:00Z' };
  assert.deepEqual(await core.readPass(apiLicence.signPass(pass, key), pair.publicKey), pass);
  assert.deepEqual(['2027-01-15', '2027-02-15', '2027-03-15'].map((d) => core.passStatus(pass, Date.parse(d))), ['premium', 'free', 'go-online']);
});

test('question packs', async () => {
  assert.equal(core.PACK_FORMAT, apiPack.PACK_FORMAT);
  const contents = { format: 1, subject: { id: 's', code: 'MTH', name: 'Mathematics' }, topics: [], prose: [], questions: [{ id: 'q', text: 'Ṣé ₦5 > $x^2$?', image: null, year: 2024, school: null, examType: 'JAMB', difficulty: 'MEDIUM', topicId: null, proseTextId: null, explanation: null, options: [{ id: 'a', label: 'A', text: '1', isCorrect: true }] }], images: {} };
  const { key, data } = apiPack.sealPack(contents);
  const bytes = new Uint8Array(data), k = new Uint8Array(key);
  assert.deepEqual(await core.openPack(bytes, k), contents);
  await assert.rejects(core.openPack(bytes, new Uint8Array(randomBytes(32))), { code: 'pack-damaged' });
  const changed = bytes.slice(); changed[40] ^= 1;
  await assert.rejects(core.openPack(changed, k), { code: 'pack-damaged' });
  const newer = apiPack.sealPack({ ...contents, format: 2 });
  await assert.rejects(core.openPack(new Uint8Array(newer.data), new Uint8Array(newer.key)), { code: 'pack-too-new' });
});
