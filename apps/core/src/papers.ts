/**
 * Which questions go in a paper. The rules match the website's
 * exam-factory.service.ts; the questions come from packs, which already leave
 * out unpublished, flagged and answerless ones.
 */
import { shuffle, type Random } from './shuffle.ts';
import { EngineError, type QuestionMeta } from './types.ts';

export const MOCK = { english: 30, prose: 10, perSubject: 40, subjects: 3, minutes: 120 } as const;
const SECONDS_PER_QUESTION = (MOCK.minutes * 60) / (MOCK.english + MOCK.prose + MOCK.subjects * MOCK.perSubject);

/** Practice runs at the mock's pace, 45 seconds a question, and never under 5 minutes. */
export function pacedMinutes(questions: number): number {
  return Math.max(5, Math.ceil((questions * SECONDS_PER_QUESTION) / 60));
}

export interface Paper {
  questionIds: string[];
  minutes: number;
}

/** JAMB also takes questions with no exam set. The others only take their own, so papers never mix. */
export function belongsTo(exam: 'JAMB' | 'WAEC' | 'NECO', q: Pick<QuestionMeta, 'examType'>): boolean {
  return q.examType === exam || (exam === 'JAMB' && q.examType === null);
}

const ids = (questions: QuestionMeta[]) => questions.map((q) => q.id);
const pick = (from: QuestionMeta[], count: number, random: Random) => ids(shuffle(from, random).slice(0, count));

/**
 * A JAMB mock: English, the novel, then the three subjects in the order chosen.
 * With no novel named, one that has questions is picked. Null means no novel.
 */
export function drawMock(
  input: { englishId: string; subjectIds: string[]; proseTextId?: string | null },
  bank: readonly QuestionMeta[],
  random: Random = Math.random,
): Paper {
  const chosen = new Set(input.subjectIds);
  if (chosen.has(input.englishId)) {
    throw new EngineError('english-included', 'Use of English is included automatically. Pick 3 other subjects.');
  }
  if (chosen.size !== MOCK.subjects || input.subjectIds.length !== MOCK.subjects) {
    throw new EngineError('three-subjects', 'Pick exactly 3 different subjects.');
  }
  const jamb = bank.filter((q) => belongsTo('JAMB', q));
  const novels = [...new Set(jamb.filter((q) => q.subjectId === input.englishId).flatMap((q) => q.proseTextId ?? []))];
  const novel = input.proseTextId === undefined ? shuffle(novels, random)[0] : input.proseTextId;
  const subjects = input.subjectIds.map((id) => pick(jamb.filter((q) => q.subjectId === id), MOCK.perSubject, random));
  const questionIds = [
    ...pick(jamb.filter((q) => q.subjectId === input.englishId && !q.proseTextId), MOCK.english, random),
    ...(novel ? pick(jamb.filter((q) => q.proseTextId === novel), MOCK.prose, random) : []),
    ...subjects.flat(),
  ];
  if (!questionIds.length) throw new EngineError('no-questions', 'There are no questions for these subjects yet.');
  return { questionIds, minutes: MOCK.minutes };
}

export function drawPractice(
  input: { exam: 'JAMB' | 'WAEC' | 'NECO'; subjectId: string; topicId?: string | null; year?: number | null; count: number },
  bank: readonly QuestionMeta[],
  random: Random = Math.random,
): Paper {
  const from = bank.filter(
    (q) =>
      q.subjectId === input.subjectId &&
      belongsTo(input.exam, q) &&
      (!input.topicId || q.topicId === input.topicId) &&
      (!input.year || q.year === input.year),
  );
  const questionIds = pick(from, input.count, random);
  if (!questionIds.length) throw new EngineError('no-questions', 'There are no questions for this choice yet.');
  return { questionIds, minutes: pacedMinutes(questionIds.length) };
}

/**
 * A paper over several subjects, shared out by weight. A subject with too few
 * questions is topped up from the others, so the paper keeps its length.
 */
export function drawMixed(
  input: { exam: 'JAMB' | 'WAEC' | 'NECO'; parts: { subjectId: string; weight: number }[]; count: number },
  bank: readonly QuestionMeta[],
  random: Random = Math.random,
): Paper {
  const limits = share(input.parts, input.count);
  const chosen = new Map<string, string[]>();
  const spare: { subjectId: string; id: string }[] = [];
  for (const { subjectId, limit } of limits) {
    const found = pick(bank.filter((q) => q.subjectId === subjectId && belongsTo(input.exam, q)), Infinity, random);
    chosen.set(subjectId, found.slice(0, limit));
    spare.push(...found.slice(limit).map((id) => ({ subjectId, id })));
  }
  let missing = input.count - [...chosen.values()].reduce((n, list) => n + list.length, 0);
  for (const extra of shuffle(spare, random)) {
    if (missing-- <= 0) break;
    chosen.get(extra.subjectId)!.push(extra.id);
  }
  // Kept subject by subject, as on a real paper.
  const questionIds = [...chosen.values()].flat();
  if (!questionIds.length) throw new EngineError('no-questions', 'There are no questions for these subjects yet.');
  return { questionIds, minutes: pacedMinutes(questionIds.length) };
}

/** Splits `total` by weight. What rounding leaves over goes to the largest remainders. */
export function share(parts: { subjectId: string; weight: number }[], total: number): { subjectId: string; limit: number }[] {
  const weight = parts.reduce((sum, p) => sum + p.weight, 0);
  if (weight === 0 || total <= 0) return [];
  const quotas = parts.map((p) => {
    const raw = (total * p.weight) / weight;
    return { subjectId: p.subjectId, limit: Math.floor(raw), remainder: raw - Math.floor(raw) };
  });
  let given = quotas.reduce((sum, q) => sum + q.limit, 0);
  for (const quota of [...quotas].sort((a, b) => b.remainder - a.remainder)) {
    if (given >= total) break;
    quota.limit += 1;
    given += 1;
  }
  return quotas.map(({ subjectId, limit }) => ({ subjectId, limit }));
}
