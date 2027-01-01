/** Marking. Same results as the website's scoring.service.ts. */
import type { Option } from './types.ts';

export interface AskedQuestion {
  id: string;
  subject: { id: string; name: string };
  topic: { id: string; name: string } | null;
  year: number | null;
  options: Pick<Option, 'id' | 'isCorrect'>[];
}

export interface Tally {
  correct: number;
  total: number;
}

export interface Result {
  correct: number;
  incorrect: number;
  unanswered: number;
  /** Percent, to two decimals. */
  score: number;
  subjects: (Tally & { subjectId: string; name: string })[];
  topics: (Tally & { topicId: string; name: string })[];
  years: (Tally & { year: number })[];
}

/** `answers` maps question id to chosen option id. Skipped questions count against every total. */
export function mark(questions: readonly AskedQuestion[], answers: Readonly<Record<string, string | null | undefined>>): Result {
  let correct = 0;
  let answered = 0;
  const subjects = new Map<string, Result['subjects'][number]>();
  const topics = new Map<string, Result['topics'][number]>();
  const years = new Map<number, Result['years'][number]>();

  for (const q of questions) {
    const chosen = Object.hasOwn(answers, q.id) ? answers[q.id] : null;
    const option = chosen ? q.options.find((o) => o.id === chosen) : undefined;
    const right = option?.isCorrect ? 1 : 0;
    if (option) answered++;
    correct += right;

    const subject = subjects.get(q.subject.id) ?? { subjectId: q.subject.id, name: q.subject.name, correct: 0, total: 0 };
    subjects.set(q.subject.id, add(subject, right));
    if (q.topic) {
      const topic = topics.get(q.topic.id) ?? { topicId: q.topic.id, name: q.topic.name, correct: 0, total: 0 };
      topics.set(q.topic.id, add(topic, right));
    }
    if (q.year != null) years.set(q.year, add(years.get(q.year) ?? { year: q.year, correct: 0, total: 0 }, right));
  }

  return {
    correct,
    incorrect: answered - correct,
    unanswered: questions.length - answered,
    score: questions.length ? Math.round((correct / questions.length) * 100 * 100) / 100 : 0,
    subjects: [...subjects.values()],
    topics: [...topics.values()],
    years: [...years.values()],
  };
}

function add<T extends Tally>(tally: T, right: number): T {
  tally.total++;
  tally.correct += right;
  return tally;
}
