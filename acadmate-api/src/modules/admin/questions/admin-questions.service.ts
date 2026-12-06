import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CacheService } from '../../../cache/cache.service';
import { SitePagesService } from '../../../cache/site-pages.service';
import { Difficulty, ExamType, Prisma } from '@prisma/client';
import { syncContentHash } from '../imports/question-identity';
import { publishDecision } from '../imports/publish-rule';

/** Fields that make up a question's identity (contentHash); editing any of them re-hashes it. */
const IDENTITY_FIELDS = ['text', 'subjectId', 'examType', 'school', 'imageUrl', 'options'];

/**
 * Admin search: every word typed must appear in the question or one of its options, in any order. Only letters
 * and digits count as words, so pasted LaTeX (`$\mathrm{NaHSO_4}$`) still matches, and nothing typed can act as a
 * LIKE wildcard or escape. A pasted question id also matches.
 */
function searchWhere(search?: string): Prisma.QuestionWhereInput {
  const raw = search?.trim() ?? '';
  const words = [...new Set(raw.match(/[\p{L}\p{N}]{2,}/gu) ?? [])].slice(0, 12);
  if (words.length === 0) return raw ? { id: raw } : {};
  const allWords: Prisma.QuestionWhereInput = {
    AND: words.map((w) => ({
      OR: [
        { text: { contains: w, mode: 'insensitive' } },
        { options: { some: { text: { contains: w, mode: 'insensitive' } } } },
      ],
    })),
  };
  return { OR: [{ id: raw }, allWords] };
}

@Injectable()
export class AdminQuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly sitePages: SitePagesService,
  ) {}

  // ─── Auto-validate after create/update (ported verbatim) ─────────────────
  async autoValidateQuestion(questionId: string) {
    const [correctOption, optionCount] = await Promise.all([
      this.prisma.questionOption.findFirst({
        where: { questionId, isCorrect: true },
        select: { id: true },
      }),
      this.prisma.questionOption.count({ where: { questionId } }),
    ]);

    const issues: string[] = [];
    if (!correctOption) issues.push('no correct answer set');
    if (optionCount > 5) issues.push(`too many options (${optionCount})`);

    if (issues.length > 0) {
      const question = await this.prisma.question.findUnique({
        where: { id: questionId },
        select: { text: true, subject: { select: { name: true } } },
      });
      const preview = (question?.text ?? '').substring(0, 80);
      const type = !correctOption ? 'NO_CORRECT_ANSWER' : 'TOO_MANY_OPTIONS';
      const message = `[${question?.subject.name ?? 'Unknown'}] ${issues.join(', ')}: "${preview}…"`;

      await this.prisma.$transaction([
        this.prisma.question.update({
          where: { id: questionId },
          data: { isFlagged: true },
        }),
        this.prisma.adminNotification.create({
          data: { type, questionId, message },
        }),
      ]);
    }
  }

  // GET /admin/questions
  async listQuestions(query: {
    subjectId?: string;
    topicId?: string;
    difficulty?: Difficulty;
    examType?: ExamType;
    school?: string;
    year?: number;
    search?: string;
    limit?: number;
    offset?: number;
    flagged?: boolean;
    isPublished?: boolean;
  }) {
    const limit = Math.min(query.limit ?? 20, 500);
    const offset = query.offset ?? 0;

    const where: any = {
      ...(query.subjectId && { subjectId: query.subjectId }),
      ...(query.topicId && { topicId: query.topicId }),
      ...(query.difficulty && { difficulty: query.difficulty }),
      ...(query.examType && { examType: query.examType }),
      ...(query.school && { school: query.school }),
      ...(query.isPublished !== undefined && { isPublished: query.isPublished }),
      ...(query.flagged && { isFlagged: true }),
      ...(query.year !== undefined ? { year: query.year } : {}),
      ...searchWhere(query.search),
    };

    const [questions, total] = await Promise.all([
      this.prisma.question.findMany({
        where,
        take: limit,
        skip: offset,
        select: {
          id: true,
          text: true,
          difficulty: true,
          year: true,
          school: true,
          examType: true,
          isPublished: true,
          isFlagged: true,
          flagCount: true,
          aiAssisted: true,
          sourceType: true,
          subject: { select: { id: true, name: true } },
          topic: { select: { id: true, name: true } },
          _count: { select: { options: true } },
        },
        orderBy: [{ isFlagged: 'desc' }, { updatedAt: 'desc' }],
      }),
      this.prisma.question.count({ where }),
    ]);

    return { questions, total, limit, offset };
  }

  // GET /admin/questions/:id
  async getQuestion(id: string) {
    const question = await this.prisma.question.findUnique({
      where: { id },
      include: {
        options: { orderBy: { sortOrder: 'asc' } },
        explanation: true,
        subject: true,
        topic: true,
        proseText: { select: { id: true, title: true } },
        questionFlags: {
          select: { id: true, userId: true, resolved: true, createdAt: true },
          take: 20,
        },
      },
    });
    if (!question) throw new NotFoundException('Question not found');
    return question;
  }

  // POST /admin/questions
  async createQuestion(adminId: string, dto: any) {
    const { options, explanation, aiAssistedExplanation, ...questionData } = dto;

    const question = await this.prisma.question.create({
      data: {
        ...questionData,
        options: {
          create: options.map((opt: any, idx: number) => ({
            label: opt.label,
            text: opt.text,
            isCorrect: opt.isCorrect,
            sortOrder: opt.sortOrder ?? idx,
          })),
        },
        ...(explanation && {
          explanation: {
            create: { text: explanation, aiAssisted: aiAssistedExplanation ?? false },
          },
        }),
      },
      include: { options: true, explanation: true },
    });

    try {
      await this.prisma.adminActivityLog.create({
        data: { adminId, action: 'CREATE_QUESTION', entityType: 'question', entityId: question.id },
      });
    } catch (logErr) {
      console.error('[AdminQuestionsService] Activity log failed after createQuestion', logErr);
    }

    await syncContentHash(this.prisma, question.id); // so imports see hand-made questions as duplicates
    await this.autoValidateQuestion(question.id);
    await Promise.all([
      this.cache.delByPrefix('questions:browse:'),
      this.cache.delByPrefix('subjects:'), // _count on subjects changes
    ]);
    this.sitePages.changed();
    return question;
  }

  // PATCH /admin/questions/:id
  async updateQuestion(adminId: string, id: string, dto: any) {
    const { options, explanation, aiAssistedExplanation, correctOption, ...questionData } = dto;

    const question = await this.prisma.$transaction(async (tx) => {
      await tx.question.update({
        where: { id },
        data: {
          ...questionData,
          ...(typeof questionData.isPublished === 'boolean' && publishDecision(adminId, questionData.isPublished)),
        },
      });

      // Options are matched by label and updated in place, so the rows that
      // students' past answers point at are kept.
      if (Array.isArray(options)) {
        const existing = await tx.questionOption.findMany({ where: { questionId: id } });
        for (const [idx, opt] of options.entries()) {
          const data = { text: opt.text, isCorrect: !!opt.isCorrect, sortOrder: opt.sortOrder ?? idx };
          const match = existing.find((e) => e.label === opt.label);
          if (match) await tx.questionOption.update({ where: { id: match.id }, data });
          else await tx.questionOption.create({ data: { questionId: id, label: opt.label, ...data } });
        }
      }

      // Quick Fix sends only the label of the correct option.
      if (typeof correctOption === 'string' && correctOption) {
        // Check the label first: clearing every option and then matching none
        // would leave the question with no correct answer.
        const target = await tx.questionOption.findFirst({
          where: { questionId: id, label: correctOption },
          select: { id: true },
        });
        if (!target) throw new BadRequestException(`This question has no option "${correctOption}".`);
        await tx.questionOption.updateMany({ where: { questionId: id }, data: { isCorrect: false } });
        await tx.questionOption.updateMany({
          where: { questionId: id, label: correctOption },
          data: { isCorrect: true },
        });
      }

      if (typeof explanation === 'string' && explanation.trim()) {
        await tx.explanation.upsert({
          where: { questionId: id },
          create: { questionId: id, text: explanation, aiAssisted: aiAssistedExplanation ?? false },
          update: {
            text: explanation,
            ...(aiAssistedExplanation !== undefined && { aiAssisted: aiAssistedExplanation }),
          },
        });
      }

      return tx.question.findUniqueOrThrow({
        where: { id },
        include: { options: true, explanation: true },
      });
    });

    try {
      await this.prisma.adminActivityLog.create({
        data: { adminId, action: 'UPDATE_QUESTION', entityType: 'question', entityId: id },
      });
    } catch (logErr) {
      console.error('[AdminQuestionsService] Activity log failed after updateQuestion', logErr);
    }

    // A stale hash would block re-importing the old wording and let the new wording in as a duplicate.
    if (IDENTITY_FIELDS.some((f) => dto[f] !== undefined)) await syncContentHash(this.prisma, id);
    await this.autoValidateQuestion(id);
    await Promise.all([
      this.cache.del(`questions:detail:${id}`),
      this.cache.delByPrefix('questions:browse:'),
      this.cache.delByPrefix('subjects:'), // subjectId may have changed — _count on subjects changes
    ]);
    this.sitePages.changed();
    return question;
  }

  // DELETE /admin/questions/:id
  async deleteQuestion(adminId: string, id: string) {
    await this.prisma.question.delete({ where: { id } });
    try {
      await this.prisma.adminActivityLog.create({
        data: { adminId, action: 'DELETE_QUESTION', entityType: 'question', entityId: id },
      });
    } catch (logErr) {
      console.error('[AdminQuestionsService] Activity log failed after deleteQuestion', logErr);
    }
    await Promise.all([
      this.cache.del(`questions:detail:${id}`),
      this.cache.delByPrefix('questions:browse:'),
      this.cache.delByPrefix('subjects:'), // _count on subjects changes
    ]);
    this.sitePages.changed();
    return { deleted: true };
  }

  // PATCH /admin/questions/bulk/publish
  // Bulk publish skips flagged questions, as an import's Publish does: a flag means someone found a problem, so
  // it goes live only after that question is checked and its flag cleared. Unpublishing applies to all.
  async bulkPublish(adminId: string, ids: string[], isPublished: boolean) {
    const result = await this.prisma.question.updateMany({
      where: { id: { in: ids }, ...(isPublished && { isFlagged: false }) },
      data: publishDecision(adminId, isPublished),
    });
    const skippedFlagged = isPublished
      ? await this.prisma.question.count({ where: { id: { in: ids }, isFlagged: true } })
      : 0;
    try {
      await this.prisma.adminActivityLog.create({
        data: {
          adminId,
          action: isPublished ? 'BULK_PUBLISH' : 'BULK_UNPUBLISH',
          details: { count: result.count, ids, skippedFlagged },
        },
      });
    } catch (logErr) {
      console.error('[AdminQuestionsService] Activity log failed after bulkPublish', logErr);
    }
    await Promise.all([
      this.cache.delByPrefix('questions:'),
      this.cache.delByPrefix('subjects:'), // _count on subjects changes
    ]);
    this.sitePages.changed();
    return { updated: result.count, skippedFlagged };
  }

  // DELETE /admin/questions/bulk
  async bulkDelete(adminId: string, ids: string[]) {
    const result = await this.prisma.question.deleteMany({ where: { id: { in: ids } } });
    await this.prisma.adminActivityLog.create({
      data: { adminId, action: 'BULK_DELETE', details: { count: result.count } },
    }).catch(() => {});
    this.sitePages.changed();
    return { deleted: result.count };
  }

  // PATCH /admin/questions/bulk/unflag
  async bulkUnflag(adminId: string, ids: string[]) {
    await this.prisma.$transaction([
      this.prisma.question.updateMany({ where: { id: { in: ids } }, data: { isFlagged: false, flagCount: 0 } }),
      this.prisma.questionFlag.updateMany({
        where: { questionId: { in: ids }, resolved: false },
        data: { resolved: true, resolvedAt: new Date() },
      }),
    ]);
    await this.prisma.adminActivityLog.create({
      data: { adminId, action: 'BULK_UNFLAG', details: { count: ids.length } },
    }).catch(() => {});
    return { unflagged: ids.length };
  }

  // PATCH /admin/questions/:id/publish
  async togglePublish(adminId: string, id: string, isPublished: boolean) {
    const question = await this.prisma.question.update({
      where: { id },
      data: publishDecision(adminId, isPublished),
      select: { id: true, isPublished: true },
    });
    try {
      await this.prisma.adminActivityLog.create({
        data: {
          adminId,
          action: isPublished ? 'PUBLISH_QUESTION' : 'UNPUBLISH_QUESTION',
          entityType: 'question',
          entityId: id,
        },
      });
    } catch (logErr) {
      console.error('[AdminQuestionsService] Activity log failed after togglePublish', logErr);
    }
    await Promise.all([
      this.cache.del(`questions:detail:${id}`),
      this.cache.delByPrefix('questions:browse:'),
      this.cache.delByPrefix('subjects:'), // isPublished changed — _count on subjects changes
    ]);
    this.sitePages.changed();
    return question;
  }

  // PATCH /admin/questions/:id/resolve-flag
  async resolveFlag(adminId: string, questionId: string) {
    await this.prisma.$transaction([
      this.prisma.question.update({
        where: { id: questionId },
        data: { isFlagged: false },
      }),
      this.prisma.questionFlag.updateMany({
        where: { questionId, resolved: false },
        data: { resolved: true, resolvedAt: new Date() },
      }),
    ]);

    try {
      await this.prisma.adminActivityLog.create({
        data: { adminId, action: 'RESOLVE_FLAG', entityType: 'question', entityId: questionId },
      });
    } catch (logErr) {
      console.error('[AdminQuestionsService] Activity log failed after resolveFlag', logErr);
    }

    await this.cache.del(`questions:detail:${questionId}`);
    return { resolved: true };
  }
}
