import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { lagosDay, lagosDayStart } from '../../common/utils/lagos-day.util';
import { AnalyticsService } from '../analytics/analytics.service';
import { AiTutorSettings, SettingsService } from '../settings/settings.service';
import { StudyService } from '../study/study.service';
import { AiReply, AiService, AiTurn } from './ai.service';
import { mistakePrompt, notesPrompt, planPrompt, SOLVE_PROMPT, writePrompt } from './prompts';
import { agreed, askToSolve, readQuestions, WrittenQuestion } from './written-questions';

export type AskAbout =
  | { about: 'notes'; topicId: string; noteId: string }
  | { about: 'mistake'; resultId: string; questionId: string }
  | { about: 'plan' };
type UseKind = AskAbout['about'] | 'questions';

export interface TutorStatus {
  /** Off when it has no key, an admin turned it off, or this month's money is spent. */
  available: boolean;
  premium: boolean;
  limit: number;
  left: number;
}

const DAY_MS = 24 * 60 * 60_000;
const ANSWER_TOKENS = 4_000;
const WRITE_TOKENS = 12_000;
const NOTES_FOR_QUESTIONS = 20_000; // characters
/** Held against the cap while an answer is being written, in millionths of a dollar. */
const HOLD_MICROS = 5_000;

const monthStart = (now: Date) => lagosDayStart(`${lagosDay(now).slice(0, 7)}-01`);

@Injectable()
export class TutorService {
  private readonly logger = new Logger(TutorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly study: StudyService,
    private readonly analytics: AnalyticsService,
    private readonly ai: AiService,
  ) {}

  async status(userId: string, now = new Date()): Promise<TutorStatus> {
    const settings = await this.settings.getAiTutor();
    const [{ premium, limit, used }, spent] = await Promise.all([this.allowance(this.prisma, userId, settings, now), this.spentMicros(this.prisma, now)]);
    return { available: this.ai.ready && settings.enabled && spent < settings.monthlyCapUsd * 1e6, premium, limit, left: Math.max(0, limit - used) };
  }

  /** For the admin: what this month has cost so far. */
  async usage(now = new Date()): Promise<{ ready: boolean; spentUsd: number; questions: number }> {
    const since = { createdAt: { gte: monthStart(now) } };
    const [spent, questions] = await Promise.all([this.spentMicros(this.prisma, now), this.prisma.aiUse.count({ where: since })]);
    return { ready: this.ai.ready, spentUsd: Math.round(spent / 1e4) / 100, questions };
  }

  async ask(userId: string, about: AskAbout, messages: AiTurn[], now = new Date()): Promise<{ text: string; left: number }> {
    if (messages.length === 0 || messages.some((m, i) => m.role !== (i % 2 ? 'assistant' : 'user')) || messages.length % 2 === 0) {
      throw new BadRequestException('Send a question.');
    }
    await this.refuseDuringExam(userId, now);
    const system = await this.promptFor(userId, about, now);
    const { value, left } = await this.spend(userId, about.about, now, async (call) => {
      const text = (await call({ system, messages, effort: 'low', maxTokens: ANSWER_TOKENS })).text;
      return text ?? 'I can’t help with that one. Ask me something about your studies.';
    });
    return { text: value, left };
  }

  /** New questions on a topic. Shown to this student only, never saved to the question bank. */
  async writeQuestions(userId: string, topicId: string, now = new Date()): Promise<{ questions: WrittenQuestion[]; left: number }> {
    await this.refuseDuringExam(userId, now);
    const { topic, notes } = await this.study.getTopic(userId, topicId);
    const body = notes.flatMap((n) => (n.body ? [`${n.title}\n${n.body}`] : [])).join('\n\n').slice(0, NOTES_FOR_QUESTIONS);
    const { value, left } = await this.spend(userId, 'questions', now, async (call) => {
      const written = readQuestions((await call({
        system: writePrompt({ subject: topic.subject.name, topic: topic.name, notes: body }),
        messages: [{ role: 'user', content: 'Write the questions.' }], effort: 'medium', maxTokens: WRITE_TOKENS,
      })).text);
      if (written.length === 0) return null;
      const checked = await call({ system: SOLVE_PROMPT, messages: [{ role: 'user', content: askToSolve(written) }], effort: 'medium', maxTokens: WRITE_TOKENS });
      const good = agreed(written, checked.text);
      return good.length > 0 ? good : null;
    });
    return { questions: value, left };
  }

  private async promptFor(userId: string, about: AskAbout, now: Date): Promise<string> {
    if (about.about === 'notes') {
      const { topic, notes } = await this.study.getTopic(userId, about.topicId);
      const note = notes.find((n) => n.id === about.noteId);
      // A locked section has no body here, so Free students can't ask it out of the AI.
      if (!note?.body) throw new NotFoundException('Notes not found');
      return notesPrompt({ subject: topic.subject.name, topic: topic.name, title: note.title, body: note.body, others: notes.filter((n) => n !== note).map((n) => n.title) });
    }
    if (about.about === 'mistake') {
      const asked = await this.prisma.examSessionQuestion.findFirst({
        where: { questionId: about.questionId, examSession: { userId, result: { id: about.resultId } } },
        select: {
          examSession: { select: { userAnswers: { where: { questionId: about.questionId }, select: { optionId: true } } } },
          question: {
            select: {
              text: true, imageUrl: true, subject: { select: { name: true } }, topic: { select: { name: true } },
              proseText: { select: { title: true, author: true } }, explanation: { select: { text: true } },
              options: { select: { id: true, label: true, text: true, isCorrect: true }, orderBy: { sortOrder: 'asc' } },
            },
          },
        },
      });
      if (!asked) throw new NotFoundException('Question not found');
      const { question: q, examSession } = asked;
      const pickedId = examSession.userAnswers[0]?.optionId;
      return mistakePrompt({
        subject: q.subject.name, topic: q.topic?.name ?? null, text: q.text, hasImage: !!q.imageUrl,
        prose: q.proseText && [q.proseText.title, q.proseText.author].filter(Boolean).join(' by '),
        options: q.options, picked: q.options.find((o) => o.id === pickedId)?.label ?? null, explanation: q.explanation?.text ?? null,
      });
    }
    const [results, { date }] = await Promise.all([this.analytics.getForStudent(userId), this.settings.getUtmeDate()]);
    if (results.totalTests === 0) throw new BadRequestException('Take an exam first, so there are results to plan from.');
    const days = date ? Math.round((Date.parse(date) - Date.parse(lagosDay(now))) / DAY_MS) : -1;
    return planPrompt({
      tests: results.totalTests, average: results.averageScore, subjects: results.subjectPerformance,
      weak: results.weakTopics.slice(0, 10), daysToExam: days >= 0 ? days : null,
    });
  }

  private async refuseDuringExam(userId: string, now: Date): Promise<void> {
    const running = await this.prisma.examSession.findFirst({
      where: { userId, status: 'IN_PROGRESS', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      select: { id: true },
    });
    if (running) throw new ConflictException({ error: 'EXAM_RUNNING', message: 'You have an exam in progress. Finish it, then ask the AI.' });
  }

  /**
   * Takes one from the student's allowance, runs `work`, then records what it
   * cost. If nothing useful came back the student gets their turn back, but the
   * money is still counted.
   */
  private async spend<T>(userId: string, kind: UseKind, now: Date, work: (call: AiService['reply']) => Promise<T | null>): Promise<{ value: T; left: number }> {
    const { id, left } = await this.take(userId, kind, now);
    let costMicros = 0;
    const call: AiService['reply'] = async (request) => {
      const reply: AiReply = await this.ai.reply(request);
      costMicros += reply.costMicros;
      return reply;
    };
    let value: T | null = null;
    try {
      value = await work(call);
    } catch (err) {
      this.logger.error(`AI request failed: ${(err as Error).message}`);
      // An answer we stopped waiting for is still charged, and we never learn how much.
      if ((err as Error).name === 'TimeoutError') costMicros += HOLD_MICROS;
    }
    await this.prisma.aiUse.update({ where: { id }, data: { costMicros, counted: value !== null } });
    if (value === null) throw new ServiceUnavailableException('The AI couldn’t answer just now. Try again in a minute. This one didn’t count.');
    return { value, left };
  }

  /** One at a time for all students, so nobody passes a limit and the cap holds. */
  private async take(userId: string, kind: UseKind, now: Date): Promise<{ id: string; left: number }> {
    // Read first: whoever holds the lock must not need a second connection, as those waiting may have them all.
    const settings = await this.settings.getAiTutor();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ai-use'))`;
      if (!this.ai.ready || !settings.enabled || (await this.spentMicros(tx, now)) + HOLD_MICROS > settings.monthlyCapUsd * 1e6) {
        throw new ServiceUnavailableException({ error: 'AI_OFF', message: 'The AI is resting for now. Please check back later.' });
      }
      const { premium, limit, used } = await this.allowance(tx, userId, settings, now);
      if (used >= limit) {
        throw new HttpException({
          error: premium ? 'AI_DAILY_LIMIT' : 'AI_FREE_LIMIT',
          message: premium ? `You’ve used your ${limit} AI questions for today. You get more tomorrow.` : `You’ve used your ${limit} free AI questions. Premium students get ${settings.premiumPerDay} a day.`,
        }, HttpStatus.FORBIDDEN);
      }
      const { id } = await tx.aiUse.create({ data: { userId, kind, costMicros: HOLD_MICROS, createdAt: now }, select: { id: true } });
      return { id, left: limit - used - 1 };
      // Many students can ask at the same moment. Waiting a little is better than an error.
    }, { maxWait: 15_000, timeout: 15_000 });
  }

  /** Free students get a few for good; Premium students get more, every day. */
  private async allowance(db: Pick<PrismaService, 'user' | 'aiUse'>, userId: string, settings: AiTutorSettings, now: Date) {
    const user = await db.user.findUnique({ where: { id: userId }, select: { plan: true, role: true } });
    const premium = user?.role === 'ADMIN' || user?.plan === 'PREMIUM';
    const used = await db.aiUse.count({ where: { userId, counted: true, ...(premium && { createdAt: { gte: lagosDayStart(lagosDay(now)) } }) } });
    return { premium, used, limit: premium ? settings.premiumPerDay : settings.freeTotal };
  }

  private async spentMicros(db: Pick<PrismaService, 'aiUse'>, now: Date): Promise<number> {
    const { _sum } = await db.aiUse.aggregate({ where: { createdAt: { gte: monthStart(now) } }, _sum: { costMicros: true } });
    return _sum.costMicros ?? 0;
  }
}
