/** What a student's PC is given: no answers, no explanations. */
import { seedOf, seeded, shuffle } from './shuffle.ts';
import type { PackQuestion } from './types.ts';

export interface StudentQuestion {
  id: string;
  text: string;
  image: string | null;
  proseTextId: string | null;
  options: { id: string; label: string; text: string }[];
}

// "All of the above", "both A and C", "I and II only": moving these would change their meaning.
const POINTS_AT_OTHERS = /\b(above|below|these|preceding|following options?)\b|\b[A-E]\s*(,|and|or|&)\s*[A-E]\b|\boptions?\s+[A-E]\b/i;

export function shuffleOptions<T extends { label: string; text: string }>(options: T[], seed: number): T[] {
  if (options.some((o) => POINTS_AT_OTHERS.test(o.text))) return options;
  const labels = options.map((o) => o.label);
  return shuffle(options, seeded(seed)).map((o, i) => ({ ...o, label: labels[i] }));
}

/** Fields are copied one by one, so a new field on a question is never sent by accident. */
export function forStudent(question: PackQuestion, shuffleSeed: string | null): StudentQuestion {
  const options = question.options.map(({ id, label, text }) => ({ id, label, text }));
  return {
    id: question.id,
    text: question.text,
    image: question.image,
    proseTextId: question.proseTextId,
    options: shuffleSeed === null ? options : shuffleOptions(options, seedOf(`${shuffleSeed}:${question.id}`)),
  };
}

/** Subject by subject. With a seed, each student gets their own order inside each one, the same after a restart. */
export function orderFor(questions: { id: string; subjectId: string }[], shuffleSeed: string | null): string[] {
  const subjects = new Map<string, string[]>();
  for (const q of questions) subjects.set(q.subjectId, [...(subjects.get(q.subjectId) ?? []), q.id]);
  return [...subjects].flatMap(([subjectId, list]) => (shuffleSeed === null ? list : shuffle(list, seeded(seedOf(`${shuffleSeed}:${subjectId}`)))));
}
