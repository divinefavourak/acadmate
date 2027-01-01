import { Prisma } from '@prisma/client';

/**
 * For raw queries on `questions q`: only what belongs in UTME practice and
 * mocks. That's JAMB questions and ones with no exam set. WAEC, NECO and
 * Post-UTME papers share the same subjects but are drawn on their own.
 */
export const UTME_QUESTIONS = Prisma.sql`(q."examType" IS NULL OR q."examType" = 'JAMB'::"ExamType")`;
