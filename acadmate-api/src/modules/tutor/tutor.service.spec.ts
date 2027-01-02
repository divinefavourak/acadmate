import { DEFAULT_AI_TUTOR } from '../settings/settings.service';
import { AiReply, AiRequest } from './ai.service';
import { TutorService } from './tutor.service';
import { agreed, readQuestions } from './written-questions';

const NOW = new Date('2027-01-02T12:00:00Z');
const HOUR = 3_600_000;
const hi = [{ role: 'user' as const, content: 'Explain this' }];
const question = (answer: number, text = 'What is 2 + 2?') => ({ text, options: ['1', '2', '3', '4'], answer, explanation: 'Count them.' });

interface Use { id: string; userId: string; kind: string; costMicros: number; counted: boolean; createdAt: Date }

function setup({ plan = 'FREE', replies = [] as (AiReply | Error)[], settings = {}, ready = true } = {}) {
  const uses: Use[] = [];
  const state = { running: null as object | null, asked: null as object | null };
  const matches = (u: Use, w: { userId?: string; counted?: boolean; createdAt?: { gte: Date } }) =>
    (!w.userId || u.userId === w.userId) && (w.counted === undefined || u.counted === w.counted) && (!w.createdAt || u.createdAt >= w.createdAt.gte);
  const prisma = {
    $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
    $executeRaw: jest.fn(),
    user: { findUnique: async () => ({ plan, role: 'STUDENT' }) },
    examSession: { findFirst: async () => state.running },
    examSessionQuestion: { findFirst: jest.fn(async () => state.asked) },
    aiUse: {
      count: async ({ where }: { where: object }) => uses.filter((u) => matches(u, where)).length,
      aggregate: async ({ where }: { where: object }) => ({ _sum: { costMicros: uses.filter((u) => matches(u, where)).reduce((n, u) => n + u.costMicros, 0) } }),
      create: async ({ data }: { data: Omit<Use, 'id' | 'counted'> }) => { const use = { id: `u${uses.length}`, counted: true, ...data }; uses.push(use); return use; },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Use> }) => Object.assign(uses.find((u) => u.id === where.id)!, data),
    },
  };
  const reply = jest.fn(async (_: AiRequest) => {
    const next = replies.shift() ?? { text: 'Because it is.', costMicros: 400 };
    if (next instanceof Error) throw next;
    return next;
  });
  const study = {
    getTopic: async () => ({
      topic: { name: 'Algebra', subject: { name: 'Mathematics' } },
      notes: [{ id: 'n1', title: 'Basics', body: 'x is a letter' }, { id: 'n2', title: 'Secret', body: null }],
    }),
  };
  const analytics = { getForStudent: async () => ({ totalTests: 2, averageScore: 41.6, subjectPerformance: [], weakTopics: [{ name: 'Surds', percentage: 20, total: 10 }] }) };
  const config = { getAiTutor: async () => ({ ...DEFAULT_AI_TUTOR, ...settings }), getUtmeDate: async () => ({ date: '2027-04-15' }) };
  const service = new TutorService(prisma as never, config as never, study as never, analytics as never, { ready, reply } as never);
  return { service, uses, reply, state, prisma };
}
const notes = { about: 'notes' as const, topicId: 't1', noteId: 'n1' };

describe('TutorService', () => {
  it('gives a free student three answers for good', async () => {
    const { service, uses } = setup();
    expect(await service.ask('ada', notes, hi, NOW)).toEqual({ text: 'Because it is.', left: 2 });
    await service.ask('ada', notes, hi, NOW);
    expect((await service.ask('ada', notes, hi, NOW)).left).toBe(0);
    const later = new Date(NOW.getTime() + 400 * 24 * HOUR);
    await expect(service.ask('ada', notes, hi, later)).rejects.toMatchObject({ status: 403, response: { error: 'AI_FREE_LIMIT' } });
    expect(uses.map((u) => u.costMicros)).toEqual([400, 400, 400]);
    expect((await service.ask('obi', notes, hi, NOW)).left).toBe(2);
  });

  it('gives a Premium student a new allowance at midnight in Lagos', async () => {
    const { service } = setup({ plan: 'PREMIUM', settings: { premiumPerDay: 1 } });
    await service.ask('ada', notes, hi, NOW);
    await expect(service.ask('ada', notes, hi, new Date('2027-01-02T22:59:00Z'))).rejects.toMatchObject({ response: { error: 'AI_DAILY_LIMIT' } });
    expect((await service.ask('ada', notes, hi, new Date('2027-01-02T23:01:00Z'))).left).toBe(0);
  });

  it('stops for everyone when the month has cost too much, and starts again next month', async () => {
    const { service } = setup({ settings: { monthlyCapUsd: 1 }, replies: [{ text: 'Long answer', costMicros: 999_000 }] });
    await service.ask('ada', notes, hi, NOW);
    await expect(service.ask('obi', notes, hi, NOW)).rejects.toMatchObject({ status: 503, response: { error: 'AI_OFF' } });
    await expect(service.ask('obi', notes, hi, new Date('2027-02-01T09:00:00Z'))).resolves.toBeTruthy();
  });

  it.each([[{ ready: false }], [{ settings: { enabled: false } }]])('is off with %j', async (options) => {
    const { service, reply } = setup(options);
    expect((await service.status('ada', NOW)).available).toBe(false);
    await expect(service.ask('ada', notes, hi, NOW)).rejects.toMatchObject({ response: { error: 'AI_OFF' } });
    expect(reply).not.toHaveBeenCalled();
  });

  it('gives the turn back when the AI fails', async () => {
    const timeout = Object.assign(new Error('slow'), { name: 'TimeoutError' });
    const { service, uses } = setup({ replies: [new Error('down'), timeout] });
    await expect(service.ask('ada', notes, hi, NOW)).rejects.toMatchObject({ status: 503 });
    await expect(service.ask('ada', notes, hi, NOW)).rejects.toMatchObject({ status: 503 });
    expect(uses.map((u) => [u.counted, u.costMicros])).toEqual([[false, 0], [false, 5_000]]);
    expect((await service.status('ada', NOW)).left).toBe(3);
  });

  it('stays quiet while an exam is running', async () => {
    const { service, state, reply } = setup();
    state.running = { id: 's1' };
    await expect(service.ask('ada', notes, hi, NOW)).rejects.toMatchObject({ status: 409, response: { error: 'EXAM_RUNNING' } });
    await expect(service.writeQuestions('ada', 't1', NOW)).rejects.toMatchObject({ status: 409 });
    expect(reply).not.toHaveBeenCalled();
  });

  it('never sends a section the student has not unlocked', async () => {
    const { service, reply, uses } = setup();
    await expect(service.ask('ada', { ...notes, noteId: 'n2' }, hi, NOW)).rejects.toMatchObject({ status: 404 });
    expect(reply).not.toHaveBeenCalled();
    expect(uses).toHaveLength(0);
  });

  it('explains only a question from the student’s own finished exam', async () => {
    const { service, state, reply, prisma } = setup();
    const mistake = { about: 'mistake' as const, resultId: 'r1', questionId: 'q1' };
    await expect(service.ask('ada', mistake, hi, NOW)).rejects.toMatchObject({ status: 404 });
    expect(prisma.examSessionQuestion.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { questionId: 'q1', examSession: { userId: 'ada', result: { id: 'r1' } } } }));
    state.asked = {
      examSession: { userAnswers: [{ optionId: 'o1' }] },
      question: {
        text: 'Pick B', imageUrl: 'https://x/y.png', subject: { name: 'Physics' }, topic: null, proseText: null, explanation: null,
        options: [{ id: 'o1', label: 'A', text: 'no', isCorrect: false }, { id: 'o2', label: 'B', text: 'yes', isCorrect: true }],
      },
    };
    await service.ask('ada', mistake, hi, NOW);
    const { system } = reply.mock.calls[0][0];
    expect(system).toContain('Marked answer: B');
    expect(system).toContain('The student chose: A');
    expect(system).toContain('picture that you can\'t see');
  });

  it('plans from results, with the days left', async () => {
    const { service, reply } = setup();
    await service.ask('ada', { about: 'plan' }, hi, NOW);
    expect(reply.mock.calls[0][0].system).toMatch(/Days until the UTME: 103[\s\S]*Surds: 20%/);
  });

  it('only accepts a conversation that ends with the student', async () => {
    const { service } = setup();
    await expect(service.ask('ada', notes, [...hi, { role: 'assistant', content: 'ok' }], NOW)).rejects.toMatchObject({ status: 400 });
    await expect(service.ask('ada', notes, [...hi, ...hi, ...hi], NOW)).rejects.toMatchObject({ status: 400 });
  });

  it('keeps written questions only where a second try agrees', async () => {
    const written = JSON.stringify([question(3), question(0, 'Wrong key')]);
    const { service, uses, reply } = setup({ replies: [{ text: `\`\`\`json\n${written}\n\`\`\``, costMicros: 900 }, { text: '[3, 3]', costMicros: 600 }] });
    expect(await service.writeQuestions('ada', 't1', NOW)).toEqual({ questions: [question(3)], left: 2 });
    expect(uses[0]).toMatchObject({ costMicros: 1500, counted: true });
    expect(reply.mock.calls[1][0].messages[0].content).not.toContain('Count them');
  });

  it('does not charge the student when no question passes the check', async () => {
    const { service, uses } = setup({ replies: [{ text: JSON.stringify([question(1)]), costMicros: 900 }, { text: '[3]', costMicros: 600 }] });
    await expect(service.writeQuestions('ada', 't1', NOW)).rejects.toMatchObject({ status: 503 });
    expect(uses[0]).toMatchObject({ costMicros: 1500, counted: false });
  });
});

describe('written questions', () => {
  it('drops anything that could not be shown', () => {
    const bad = [{ ...question(4) }, { ...question(1), options: ['1', '1 ', '2', '3'] }, { ...question(1), options: ['1', '2'] }, { ...question(1), text: '' }, null, 'x'];
    expect(readQuestions(JSON.stringify([...bad, question(3)]))).toEqual([question(3)]);
    expect(readQuestions('Sorry, no.')).toEqual([]);
    expect(readQuestions('[{"text": ')).toEqual([]);
  });

  it('trusts no check that answers a different number of questions', () => {
    expect(agreed([question(3), question(3)], '[3]')).toEqual([]);
  });
});
