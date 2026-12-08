import { Injectable } from '@nestjs/common';

// ─── Types ────────────────────────────────────────────────────────────────────
export type ScoringAnswer = {
  questionId: string;
  isCorrect: boolean | null;
};

/** A question the session asked, answered or not. */
export type ScoringQuestion = {
  questionId: string;
  question: {
    subjectId: string;
    topicId: string | null;
    year?: number | null;
    subject: { id: string; name: string };
    topic: { id: string; name: string } | null;
  };
};

export type SubjectBreakdownEntry = {
  subjectId: string;
  name: string;
  correct: number;
  total: number;
};

export type TopicBreakdownEntry = {
  topicId: string;
  name: string;
  correct: number;
  total: number;
};

export type YearBreakdownEntry = {
  year: number;
  correct: number;
  total: number;
};

export type ScoreResult = {
  correct: number;
  incorrect: number;
  unanswered: number;
  score: number;
  subjectBreakdown: SubjectBreakdownEntry[];
  topicBreakdown: TopicBreakdownEntry[];
  yearBreakdown: YearBreakdownEntry[];
};

@Injectable()
export class ScoringService {
  /**
   * Computes the score and the subject, topic and paper-year breakdowns.
   *
   * The breakdowns count every question the session asked (`questions`), not
   * only the answered ones: a skipped question is a question not got right.
   * Counting answers alone made 1 right + 1 skipped read as 100%, dropped
   * subjects whose questions were all skipped, and let skipping raise a
   * student's past-paper leaderboard accuracy.
   */
  computeScore(
    answers: ScoringAnswer[],
    totalQuestions: number,
    questions: ScoringQuestion[],
  ): ScoreResult {
    const correct = answers.filter((a) => a.isCorrect === true).length;
    const incorrect = answers.filter((a) => a.isCorrect === false).length;
    const unanswered = totalQuestions - answers.length;
    const score = totalQuestions > 0 ? (correct / totalQuestions) * 100 : 0;

    const rightIds = new Set(answers.filter((a) => a.isCorrect === true).map((a) => a.questionId));

    const subjectMap = new Map<string, SubjectBreakdownEntry>();
    const topicMap = new Map<string, TopicBreakdownEntry>();
    const yearMap = new Map<number, YearBreakdownEntry>();

    for (const { questionId, question: q } of questions) {
      const right = rightIds.has(questionId) ? 1 : 0;

      const subject = subjectMap.get(q.subjectId) ?? { subjectId: q.subjectId, name: q.subject.name, correct: 0, total: 0 };
      subject.total++;
      subject.correct += right;
      subjectMap.set(q.subjectId, subject);

      if (q.topicId && q.topic) {
        const topic = topicMap.get(q.topicId) ?? { topicId: q.topicId, name: q.topic.name, correct: 0, total: 0 };
        topic.total++;
        topic.correct += right;
        topicMap.set(q.topicId, topic);
      }

      if (q.year != null) {
        const year = yearMap.get(q.year) ?? { year: q.year, correct: 0, total: 0 };
        year.total++;
        year.correct += right;
        yearMap.set(q.year, year);
      }
    }

    return {
      correct,
      incorrect,
      unanswered,
      score: Math.round(score * 100) / 100,
      subjectBreakdown: [...subjectMap.values()],
      topicBreakdown: [...topicMap.values()],
      yearBreakdown: [...yearMap.values()],
    };
  }
}
