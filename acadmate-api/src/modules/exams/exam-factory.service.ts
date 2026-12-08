import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { seenByUser } from '../quota/quota.service';

// Post-UTME questions are institution past papers (examType = POST_UTME, tagged
// with a school) and share subjects/topics with the general bank. Every UTME-side
// draw excludes them with `examType IS DISTINCT FROM 'POST_UTME'` (IS DISTINCT FROM
// so NULL/JAMB/WAEC questions still qualify); only buildPostUtme pulls them in
// deliberately. Live sessions exclude them only on the whole-bank fallback draw —
// when an admin explicitly selects subjects, POST_UTME papers in those subjects
// are included (see buildLive).

// ─── UTME constants (preserved exactly) ──────────────────────────────────────
const UTME_ENGLISH_QUESTIONS = 30;
const UTME_PROSE_QUESTIONS = 10;
const UTME_SUBJECT_QUESTIONS = 40;
const UTME_DURATION_MINUTES = 120;

/**
 * Practice and Topic run at the Mock's pace: 120 minutes for its 160
 * questions, 45 seconds each (Post-UTME uses the same). The clock follows
 * the questions actually drawn, which can be fewer than asked for.
 */
const SECONDS_PER_QUESTION =
  (UTME_DURATION_MINUTES * 60) /
  (UTME_ENGLISH_QUESTIONS + UTME_PROSE_QUESTIONS + 3 * UTME_SUBJECT_QUESTIONS);
export function pacedMinutes(questionCount: number): number {
  return Math.max(5, Math.ceil((questionCount * SECONDS_PER_QUESTION) / 60));
}
const ENGLISH_CODE = 'ENG';

// Post-UTME composition: English + Math + General Knowledge + 2–3 elective UTME subjects.
// Weights are tuned for a 40-question paper, then scaled to the requested
// question count so shorter packs keep the same rough balance.
const POST_UTME_SPLIT = {
  ENG: 10,
  MTH: 10,
  GEN: 5,
  UTME_PER_SUBJECT: 5,
} as const;

// ─── Input types (identical to original lib/services/exam-factory.ts) ─────────
export type MockExamInput = {
  mode: 'MOCK';
  subjectIds: string[];
  proseTextId?: string;
};

// excludeSeenBy: a user id. Free accounts only get questions they haven't
// been served before, so each of their free questions is a new one.
export type PracticeExamInput = {
  mode: 'PRACTICE';
  subjectId: string;
  questionCount: number;
  excludeSeenBy?: string;
};

export type TopicExamInput = {
  mode: 'TOPIC';
  subjectId: string;
  topicId: string;
  questionCount: number;
  excludeSeenBy?: string;
};

export type PostUtmeExamInput = {
  mode: 'POST_UTME';
  school: string;
  year?: number;
  questionCount: number;
  utmeSubjectIds: string[];
};

// Live sessions compose a custom paper: N questions spread evenly across the
// chosen subjects (or across the whole published bank when none are chosen).
// The duration is dictated by the live session config, not the factory.
export type LiveExamInput = {
  mode: 'LIVE';
  subjectIds: string[];
  questionCount: number;
};

export type ExamFactoryInput =
  | MockExamInput
  | PracticeExamInput
  | TopicExamInput
  | PostUtmeExamInput
  | LiveExamInput;

export type ExamFactoryResult = {
  questionIds: string[];
  durationMinutes: number;
};

// ─── Error (preserves statusHint for HTTP response mapping) ─────────────────
export class ExamFactoryError extends Error {
  constructor(
    message: string,
    public readonly statusHint: 400 | 422 | 500 = 422,
  ) {
    super(message);
    this.name = 'ExamFactoryError';
  }
}

function unseenOnly(userId: string | undefined): Prisma.Sql {
  return userId ? Prisma.sql`AND NOT ${seenByUser(userId)}` : Prisma.empty;
}

/** The shared Prisma client, or an interactive transaction. */
type Db = PrismaService | Prisma.TransactionClient;

@Injectable()
export class ExamFactoryService {
  constructor(private readonly prisma: PrismaService) {}

  // Whether a subject or topic has any drawable question at all, ignoring
  // what the user has seen. Tells "nothing here" apart from "you've had them all".
  private async anyEligible(db: Db, column: 'subjectId' | 'topicId', id: string): Promise<boolean> {
    const rows = await db.$queryRaw<{ one: number }[]>`
      SELECT 1 AS one FROM questions q
      WHERE ${column === 'subjectId' ? Prisma.sql`q."subjectId"` : Prisma.sql`q."topicId"`} = ${id}
        AND q."isPublished" = true
        AND q."isFlagged" = false
        AND q."examType" IS DISTINCT FROM 'POST_UTME'::"ExamType"
        AND EXISTS (
          SELECT 1 FROM question_options qo
          WHERE qo."questionId" = q.id AND qo."isCorrect" = true
        )
      LIMIT 1
    `;
    return rows.length > 0;
  }

  /**
   * `db` defaults to the shared pool. A free account's start passes its
   * transaction, so the draw runs on the connection that already holds the
   * quota lock instead of needing a second one from the pool.
   */
  async build(input: ExamFactoryInput, db: Db = this.prisma): Promise<ExamFactoryResult> {
    switch (input.mode) {
      case 'MOCK':
        return this.buildMock(input, db);
      case 'PRACTICE':
        return this.buildPractice(input, db);
      case 'TOPIC':
        return this.buildTopic(input, db);
      case 'POST_UTME':
        return this.buildPostUtme(input, db);
      case 'LIVE':
        return this.buildLive(input, db);
    }
  }

  // ─── Live session paper ──────────────────────────────────────────────────
  // Evenly distributes questionCount across the chosen subjects. When no
  // subjects are chosen, draws from the entire published bank.
  private async buildLive(input: LiveExamInput, db: Db): Promise<ExamFactoryResult> {
    const desiredCount = Math.max(1, input.questionCount);

    if (input.subjectIds.length === 0) {
      const rows = await db.$queryRaw<{ id: string }[]>`
        SELECT q.id FROM questions q
        WHERE q."isPublished" = true
          AND q."isFlagged" = false
          AND q."examType" IS DISTINCT FROM 'POST_UTME'::"ExamType"
          AND EXISTS (
            SELECT 1 FROM question_options qo
            WHERE qo."questionId" = q.id AND qo."isCorrect" = true
          )
        ORDER BY RANDOM()
        LIMIT ${desiredCount}
      `;
      const questionIds = fisherYates(rows.map((r) => r.id));
      if (questionIds.length === 0) {
        throw new ExamFactoryError(
          'No published questions are available for this live session yet.',
          422,
        );
      }
      return { questionIds, durationMinutes: 0 };
    }

    const buckets = allocateBucketLimits(
      input.subjectIds.map((subjectId) => ({ subjectId, weight: 1 })),
      desiredCount,
    );

    // When the admin explicitly picks subjects, honour that choice fully: draw
    // from every published question in those subjects, INCLUDING POST_UTME past
    // papers. The whole-bank fallback above still excludes POST_UTME so a
    // no-subject Live draw never leaks school-specific papers unintentionally.
    const batches = await Promise.all(
      buckets.map(({ subjectId }) =>
        db.$queryRaw<{ id: string }[]>`
          SELECT q.id FROM questions q
          WHERE q."subjectId" = ${subjectId}
            AND q."isPublished" = true
            AND q."isFlagged" = false
            AND EXISTS (
              SELECT 1 FROM question_options qo
              WHERE qo."questionId" = q.id AND qo."isCorrect" = true
            )
          ORDER BY RANDOM()
          LIMIT ${desiredCount}
        `,
      ),
    );

    // Take each bucket's quota first, then top up from any surplus so a sparse
    // subject doesn't shrink the whole paper below the requested count.
    const selected: string[] = [];
    const surplus: string[] = [];
    batches.forEach((batch, index) => {
      const shuffled = fisherYates(batch.map((r) => r.id));
      selected.push(...shuffled.slice(0, buckets[index].limit));
      surplus.push(...shuffled.slice(buckets[index].limit));
    });

    const collected = [...selected, ...fisherYates(surplus)].slice(0, desiredCount);

    if (collected.length === 0) {
      throw new ExamFactoryError(
        'No published questions are available for the selected subjects.',
        422,
      );
    }

    return { questionIds: fisherYates(collected), durationMinutes: 0 };
  }

  private async buildMock(input: MockExamInput, db: Db): Promise<ExamFactoryResult> {
    const english = await db.subject.findFirst({
      where: { code: ENGLISH_CODE, isActive: true },
      select: { id: true },
    });

    if (!english) {
      throw new ExamFactoryError(
        'Use of English subject is not configured in the system',
        500,
      );
    }

    if (input.subjectIds.includes(english.id)) {
      throw new ExamFactoryError(
        'Use of English is included automatically — please select 3 other subjects',
        400,
      );
    }

    let proseId = input.proseTextId ?? null;
    if (!proseId) {
      const randomProse = await db.proseText.findFirst({
        where: { isPublished: true },
        select: { id: true },
      });
      proseId = randomProse?.id ?? null;
    }

    const [engRows, proseRows] = await Promise.all([
      db.$queryRaw<{ id: string }[]>`
        SELECT q.id FROM questions q
        WHERE q."subjectId" = ${english.id}
          AND q."isPublished" = true
          AND q."isFlagged" = false
          AND q."examType" IS DISTINCT FROM 'POST_UTME'::"ExamType"
          AND q."proseTextId" IS NULL
          AND EXISTS (
            SELECT 1 FROM question_options qo
            WHERE qo."questionId" = q.id AND qo."isCorrect" = true
          )
        ORDER BY RANDOM()
        LIMIT ${UTME_ENGLISH_QUESTIONS}
      `,
      proseId
        ? db.$queryRaw<{ id: string }[]>`
            SELECT q.id FROM questions q
            WHERE q."proseTextId" = ${proseId}
              AND q."isPublished" = true
              AND q."isFlagged" = false
              AND q."examType" IS DISTINCT FROM 'POST_UTME'::"ExamType"
              AND EXISTS (
                SELECT 1 FROM question_options qo
                WHERE qo."questionId" = q.id AND qo."isCorrect" = true
              )
            ORDER BY RANDOM()
            LIMIT ${UTME_PROSE_QUESTIONS}
          `
        : Promise.resolve<{ id: string }[]>([]),
    ]);

    const subjectBatches = await Promise.all(
      input.subjectIds.map((sid) =>
        db.$queryRaw<{ id: string }[]>`
          SELECT q.id FROM questions q
          WHERE q."subjectId" = ${sid}
            AND q."isPublished" = true
            AND q."isFlagged" = false
            AND q."examType" IS DISTINCT FROM 'POST_UTME'::"ExamType"
            AND EXISTS (
              SELECT 1 FROM question_options qo
              WHERE qo."questionId" = q.id AND qo."isCorrect" = true
            )
          ORDER BY RANDOM()
          LIMIT ${UTME_SUBJECT_QUESTIONS}
        `,
      ),
    );

    const questionIds = [
      ...fisherYates(engRows.map((r) => r.id)),
      ...fisherYates(proseRows.map((r) => r.id)),
      ...subjectBatches.flatMap((batch) => fisherYates(batch.map((r) => r.id))),
    ];

    if (questionIds.length === 0) {
      throw new ExamFactoryError(
        'No questions available for the selected subjects',
        422,
      );
    }

    return { questionIds, durationMinutes: UTME_DURATION_MINUTES };
  }

  private async buildPractice(
    input: PracticeExamInput,
    db: Db,
  ): Promise<ExamFactoryResult> {
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT q.id FROM questions q
      WHERE q."subjectId" = ${input.subjectId}
        AND q."isPublished" = true
        AND q."isFlagged" = false
        AND q."examType" IS DISTINCT FROM 'POST_UTME'::"ExamType"
        AND EXISTS (
          SELECT 1 FROM question_options qo
          WHERE qo."questionId" = q.id AND qo."isCorrect" = true
        )
        ${unseenOnly(input.excludeSeenBy)}
      ORDER BY RANDOM()
      LIMIT ${input.questionCount}
    `;

    const questionIds = fisherYates(rows.map((r) => r.id));

    if (questionIds.length === 0) {
      if (input.excludeSeenBy && (await this.anyEligible(db, 'subjectId', input.subjectId))) {
        throw new ExamFactoryError(
          "You've already had every question we have in this subject. Premium lets you practise them again.",
          422,
        );
      }
      throw new ExamFactoryError(
        'No questions available for this selection',
        422,
      );
    }

    return { questionIds, durationMinutes: pacedMinutes(questionIds.length) };
  }

  private async buildTopic(input: TopicExamInput, db: Db): Promise<ExamFactoryResult> {
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT q.id FROM questions q
      WHERE q."topicId" = ${input.topicId}
        AND q."isPublished" = true
        AND q."isFlagged" = false
        AND q."examType" IS DISTINCT FROM 'POST_UTME'::"ExamType"
        AND EXISTS (
          SELECT 1 FROM question_options qo
          WHERE qo."questionId" = q.id AND qo."isCorrect" = true
        )
        ${unseenOnly(input.excludeSeenBy)}
      ORDER BY RANDOM()
      LIMIT ${input.questionCount}
    `;

    const questionIds = fisherYates(rows.map((r) => r.id));

    if (questionIds.length === 0) {
      if (input.excludeSeenBy && (await this.anyEligible(db, 'topicId', input.topicId))) {
        throw new ExamFactoryError(
          "You've already had every question in this topic. Pick another topic to use your free questions.",
          422,
        );
      }
      throw new ExamFactoryError(
        'No questions available for this selection',
        422,
      );
    }

    return { questionIds, durationMinutes: pacedMinutes(questionIds.length) };
  }

  private async buildPostUtme(
    input: PostUtmeExamInput,
    db: Db,
  ): Promise<ExamFactoryResult> {
    // Resolve the fixed-by-code subjects (English, Math, General Knowledge).
    // GEN may not be seeded yet — missing fixed subjects are silently skipped
    // so the feature still ships a useful paper.
    const fixed = await db.subject.findMany({
      where: { code: { in: ['ENG', 'MTH', 'GEN'] }, isActive: true },
      select: { id: true, code: true },
    });
    const fixedById = new Map(fixed.map((s) => [s.code, s.id]));

    const weightedBuckets: { subjectId: string; weight: number }[] = [];
    const engId = fixedById.get('ENG');
    const mthId = fixedById.get('MTH');
    const genId = fixedById.get('GEN');
    if (engId) weightedBuckets.push({ subjectId: engId, weight: POST_UTME_SPLIT.ENG });
    if (mthId) weightedBuckets.push({ subjectId: mthId, weight: POST_UTME_SPLIT.MTH });
    if (genId) weightedBuckets.push({ subjectId: genId, weight: POST_UTME_SPLIT.GEN });

    // UTME combination subjects — skip any that overlap with ENG/MTH/GEN
    // (a student picking Math as one of their three would otherwise double-count).
    const fixedIds = new Set(weightedBuckets.map((b) => b.subjectId));
    for (const sid of input.utmeSubjectIds) {
      if (fixedIds.has(sid)) continue;
      weightedBuckets.push({ subjectId: sid, weight: POST_UTME_SPLIT.UTME_PER_SUBJECT });
    }

    const yearFilter = input.year ?? null;
    const desiredCount = input.questionCount;
    const buckets = allocateBucketLimits(weightedBuckets, desiredCount);

    const batches = await Promise.all(
      buckets.map(({ subjectId }) =>
        yearFilter != null
          ? db.$queryRaw<{ id: string }[]>`
              SELECT q.id FROM questions q
              WHERE q."school" = ${input.school}
                AND q."examType" = 'POST_UTME'::"ExamType"
                AND q."year" = ${yearFilter}
                AND q."subjectId" = ${subjectId}
                AND q."isPublished" = true
                AND q."isFlagged" = false
                AND EXISTS (
                  SELECT 1 FROM question_options qo
                  WHERE qo."questionId" = q.id AND qo."isCorrect" = true
                )
              ORDER BY RANDOM()
              LIMIT ${desiredCount}
            `
          : db.$queryRaw<{ id: string }[]>`
              SELECT q.id FROM questions q
              WHERE q."school" = ${input.school}
                AND q."examType" = 'POST_UTME'::"ExamType"
                AND q."subjectId" = ${subjectId}
                AND q."isPublished" = true
                AND q."isFlagged" = false
                AND EXISTS (
                  SELECT 1 FROM question_options qo
                  WHERE qo."questionId" = q.id AND qo."isCorrect" = true
                )
              ORDER BY RANDOM()
              LIMIT ${desiredCount}
            `,
      ),
    );

    const selected: string[] = [];
    const surplus: string[] = [];
    batches.forEach((batch, index) => {
      const shuffled = fisherYates(batch.map((r) => r.id));
      selected.push(...shuffled.slice(0, buckets[index].limit));
      surplus.push(...shuffled.slice(buckets[index].limit));
    });

    const collected = [...selected, ...fisherYates(surplus)].slice(0, desiredCount);

    if (collected.length < desiredCount) {
      throw new ExamFactoryError(
        `Not enough Post-UTME questions for "${input.school}"${input.year ? ` (${input.year})` : ''} ` +
          `with your subject combination. Found ${collected.length} - need ${desiredCount}.`,
        422,
      );
    }

    const questionIds = fisherYates(collected);
    return { questionIds, durationMinutes: Math.round(desiredCount * 0.75) };
  }
}

// ─── Fisher-Yates shuffle (identical to original) ─────────────────────────────
function allocateBucketLimits(
  buckets: { subjectId: string; weight: number }[],
  total: number,
): { subjectId: string; limit: number }[] {
  const totalWeight = buckets.reduce((sum, bucket) => sum + bucket.weight, 0);
  if (totalWeight === 0 || total <= 0) return [];

  const quotas = buckets.map((bucket) => {
    const raw = (total * bucket.weight) / totalWeight;
    return {
      subjectId: bucket.subjectId,
      limit: Math.floor(raw),
      remainder: raw - Math.floor(raw),
    };
  });

  let assigned = quotas.reduce((sum, quota) => sum + quota.limit, 0);
  for (const quota of [...quotas].sort((a, b) => b.remainder - a.remainder)) {
    if (assigned >= total) break;
    quota.limit += 1;
    assigned += 1;
  }

  return quotas.map(({ subjectId, limit }) => ({ subjectId, limit }));
}

function fisherYates<T>(array: T[]): T[] {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
