import type { Prisma } from '@prisma/client';
import type { ScoreResult } from './scoring.service';

/** Saves a marked session's result and its breakdowns. Call it inside a transaction. */
export async function saveResult(
  tx: Prisma.TransactionClient,
  session: { examSessionId: string; userId: string; totalQuestions: number; createdAt?: Date },
  { correct, incorrect, unanswered, score, subjectBreakdown, topicBreakdown, yearBreakdown }: ScoreResult,
) {
  const result = await tx.result.create({
    data: {
      ...session,
      correct,
      incorrect,
      unanswered,
      score,
      subjectBreakdown: Object.fromEntries(subjectBreakdown.map((s) => [s.subjectId, s])),
      topicBreakdown: Object.fromEntries(topicBreakdown.map((t) => [t.topicId, t])),
    },
  });
  const resultId = result.id;
  if (subjectBreakdown.length) await tx.resultSubjectBreakdown.createMany({ data: subjectBreakdown.map((s) => ({ resultId, ...s })) });
  if (topicBreakdown.length) await tx.resultTopicBreakdown.createMany({ data: topicBreakdown.map((t) => ({ resultId, ...t })) });
  // Feeds the past-paper leaderboards.
  if (yearBreakdown.length) await tx.resultYearBreakdown.createMany({ data: yearBreakdown.map((y) => ({ resultId, userId: session.userId, ...y })) });
  return result;
}
