import { ScoringService, type ScoringQuestion } from './scoring.service';

const subjects = {
  eng: { id: 'eng', name: 'Use of English' },
  phy: { id: 'phy', name: 'Physics' },
  chm: { id: 'chm', name: 'Chemistry' },
};
const topics = {
  lexis: { id: 'lexis', name: 'Lexis and Structure' },
  optics: { id: 'optics', name: 'Light and Optics' },
  electro: { id: 'electro', name: 'Electrochemistry' },
};

function q(
  questionId: string,
  subject: keyof typeof subjects,
  topic: keyof typeof topics | null,
  year: number | null = null,
): ScoringQuestion {
  const s = subjects[subject];
  const t = topic ? topics[topic] : null;
  return { questionId, question: { subjectId: s.id, subject: s, topicId: t?.id ?? null, topic: t, year } };
}

describe('ScoringService', () => {
  const scoring = new ScoringService();

  // The daily challenge seen in QA: Q1 right, Q2 wrong, Q3 to Q5 skipped.
  const questions = [
    q('q1', 'eng', 'lexis', 2020),
    q('q2', 'phy', 'optics', 2020),
    q('q3', 'chm', 'electro', 2019),
    q('q4', 'eng', 'lexis', 2020),
    q('q5', 'phy', 'optics', 2019),
  ];
  const answers = [
    { questionId: 'q1', isCorrect: true },
    { questionId: 'q2', isCorrect: false },
  ];

  it('keeps the headline counts as before', () => {
    const r = scoring.computeScore(answers, 5, questions);
    expect(r).toMatchObject({ correct: 1, incorrect: 1, unanswered: 3, score: 20 });
  });

  it('counts skipped questions in the subject breakdown', () => {
    const r = scoring.computeScore(answers, 5, questions);
    expect(r.subjectBreakdown).toEqual(
      expect.arrayContaining([
        { subjectId: 'eng', name: 'Use of English', correct: 1, total: 2 },
        { subjectId: 'phy', name: 'Physics', correct: 0, total: 2 },
        // All skipped: still listed, at 0 of 1.
        { subjectId: 'chm', name: 'Chemistry', correct: 0, total: 1 },
      ]),
    );
    expect(r.subjectBreakdown).toHaveLength(3);
  });

  it('counts skipped questions in the topic breakdown', () => {
    const r = scoring.computeScore(answers, 5, questions);
    const byId = Object.fromEntries(r.topicBreakdown.map((t) => [t.topicId, t]));
    expect(byId.lexis).toMatchObject({ correct: 1, total: 2 });
    expect(byId.optics).toMatchObject({ correct: 0, total: 2 });
    expect(byId.electro).toMatchObject({ correct: 0, total: 1 });
  });

  it('counts skipped questions in the paper-year breakdown, so skipping cannot raise board accuracy', () => {
    const r = scoring.computeScore(answers, 5, questions);
    const byYear = Object.fromEntries(r.yearBreakdown.map((y) => [y.year, y]));
    expect(byYear[2020]).toEqual({ year: 2020, correct: 1, total: 3 });
    expect(byYear[2019]).toEqual({ year: 2019, correct: 0, total: 2 });
  });

  it('skips topic and year rows for questions without them', () => {
    const r = scoring.computeScore([{ questionId: 'x', isCorrect: true }], 1, [q('x', 'eng', null, null)]);
    expect(r.subjectBreakdown).toEqual([{ subjectId: 'eng', name: 'Use of English', correct: 1, total: 1 }]);
    expect(r.topicBreakdown).toEqual([]);
    expect(r.yearBreakdown).toEqual([]);
  });
});
