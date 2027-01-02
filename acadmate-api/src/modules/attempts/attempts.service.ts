import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CacheService } from '../../cache/cache.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { DevicesService } from '../devices/devices.service';
import { EventsService } from '../events/events.service';
import { saveResult } from '../exams/save-result';
import { ScoringService } from '../exams/scoring.service';

const YEAR_MS = 365 * 24 * 60 * 60_000;

export interface AppAttempt {
  /** Made by the app, so sending the same one again changes nothing. */
  id: string;
  kind: 'mock' | 'timed' | 'study';
  startedAt: number;
  submittedAt: number;
  usedMs: number;
  limitMs?: number | null;
  /** In the order they were asked. */
  questions: string[];
  answers: Record<string, unknown>;
}

/** Papers a student finished in the phone or PC app, without internet. They show in the student's results, but never on a leaderboard. */
@Injectable()
export class AttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devices: DevicesService,
    private readonly scoring: ScoringService,
    private readonly analytics: AnalyticsService,
    private readonly cache: CacheService,
    private readonly events: EventsService,
  ) {}

  async add(token: string, attempt: AppAttempt, now = new Date()): Promise<{ saved: boolean }> {
    const { user } = await this.devices.find(token, now);
    const key = { userId_appAttemptId: { userId: user.id, appAttemptId: attempt.id } };
    if (await this.prisma.examSession.findUnique({ where: key, select: { id: true } })) return { saved: true };

    const ids = [...new Set(attempt.questions)];
    const found = await this.prisma.question.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, subjectId: true, topicId: true, year: true,
        subject: { select: { id: true, name: true } }, topic: { select: { id: true, name: true } },
        options: { select: { id: true, isCorrect: true } },
      },
    });
    const byId = new Map(found.map((q) => [q.id, q]));
    // A question deleted since the student's download can't be shown or marked here.
    const asked = ids.flatMap((id) => byId.get(id) ?? []);
    if (!asked.length) return { saved: false };

    // Marked again here. What the app says it scored is never used.
    const answers = asked.flatMap((q) => {
      const option = q.options.find((o) => o.id === attempt.answers[q.id]);
      return option ? [{ questionId: q.id, optionId: option.id, isCorrect: option.isCorrect }] : [];
    });
    const marked = this.scoring.computeScore(answers, asked.length, asked.map((question) => ({ questionId: question.id, question })));

    // A phone's date can be wrong.
    const submittedAt = new Date(Math.min(now.getTime(), Math.max(now.getTime() - YEAR_MS, attempt.submittedAt)));
    const startedAt = new Date(Math.min(submittedAt.getTime(), Math.max(now.getTime() - YEAR_MS, attempt.startedAt)));
    const mode = attempt.kind === 'mock' ? ('MOCK' as const) : ('PRACTICE' as const);
    try {
      await this.prisma.$transaction(async (tx) => {
        const session = await tx.examSession.create({
          data: {
            userId: user.id, appAttemptId: attempt.id, mode, status: 'SUBMITTED', startedAt, submittedAt, createdAt: startedAt,
            subjectId: mode === 'PRACTICE' ? asked[0].subjectId : null,
            // The time they used: a paper can be left and finished days later, and the results page shows no more than this.
            durationMinutes: Math.max(1, Math.ceil(attempt.usedMs / 60_000)), totalQuestions: asked.length,
            questions: { createMany: { data: asked.map((q, position) => ({ questionId: q.id, position })) } },
            userAnswers: { createMany: { data: answers } },
          },
          select: { id: true },
        });
        await saveResult(tx, { examSessionId: session.id, userId: user.id, totalQuestions: asked.length, createdAt: submittedAt }, marked);
      });
    } catch (err) {
      // Sent twice at once.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { saved: true };
      throw err;
    }
    void this.analytics.invalidateCache(user.id);
    void this.cache.delByPrefix(`results:list:${user.id}:`);
    this.events.record('exam_finish', user.id, { mode, score: Math.round(marked.score), app: true });
    return { saved: true };
  }
}
