/* eslint-disable @typescript-eslint/no-explicit-any */
import { Prisma } from '@prisma/client';
import { ScoringService } from '../exams/scoring.service';
import { AppAttempt, AttemptsService } from './attempts.service';

const NOW = new Date('2027-01-02T12:00:00Z');
const bank = ['q1', 'q2', 'q3'].map((id, i) => ({
  id, subjectId: 'mth', topicId: 't1', year: 2020 + i, subject: { id: 'mth', name: 'Mathematics' }, topic: { id: 't1', name: 'Algebra' },
  options: ['a', 'b'].map((o) => ({ id: `${id}-${o}`, isCorrect: o === 'b' })),
}));
const attempt = (more: Partial<AppAttempt> = {}): AppAttempt => ({
  id: 'f'.repeat(32), kind: 'timed', startedAt: NOW.getTime() - 600_000, submittedAt: NOW.getTime() - 60_000, usedMs: 500_000, limitMs: 540_000,
  questions: ['q3', 'q1', 'q2'], answers: { q1: 'q1-b', q2: 'q2-a' }, ...more,
});

function setup() {
  const sessions: Record<string, any>[] = [];
  const results: Record<string, any>[] = [];
  const many = { createMany: jest.fn() };
  const tx = {
    examSession: {
      create: jest.fn(async ({ data }) => { sessions.push(data); return { id: `s${sessions.length}` }; }),
      findUnique: jest.fn(async ({ where: { userId_appAttemptId: k } }) => sessions.find((s) => s.userId === k.userId && s.appAttemptId === k.appAttemptId) ?? null),
    },
    question: { findMany: async ({ where }: any) => bank.filter((q) => where.id.in.includes(q.id)) },
    result: { create: async ({ data }: any) => { results.push(data); return { id: 'r1' }; } },
    resultSubjectBreakdown: many, resultTopicBreakdown: many, resultYearBreakdown: many,
  };
  const prisma = { ...tx, $transaction: (fn: (t: unknown) => unknown) => fn(tx) };
  const clear = { invalidateCache: jest.fn(), delByPrefix: jest.fn(), record: jest.fn() };
  const devices = { find: jest.fn(async () => ({ user: { id: 'ada' } })) };
  const service = new AttemptsService(prisma as never, devices as never, new ScoringService(), clear as never, clear as never, clear as never);
  return { service, sessions, results, tx, clear, devices };
}

describe('AttemptsService', () => {
  it('marks the paper again and keeps the order the questions were asked in', async () => {
    const { service, sessions, results, clear } = setup();
    expect(await service.add('token', attempt(), NOW)).toEqual({ saved: true });
    expect(results[0]).toMatchObject({ userId: 'ada', totalQuestions: 3, correct: 1, incorrect: 1, unanswered: 1, score: 33.33, createdAt: new Date(NOW.getTime() - 60_000) });
    expect(sessions[0]).toMatchObject({ mode: 'PRACTICE', status: 'SUBMITTED', subjectId: 'mth', durationMinutes: 9, appAttemptId: 'f'.repeat(32) });
    expect(sessions[0].questions.createMany.data.map((q: any) => q.questionId)).toEqual(['q3', 'q1', 'q2']);
    expect(clear.invalidateCache).toHaveBeenCalledWith('ada');
  });

  it('keeps the time used on a paper that was left overnight', async () => {
    const { service, sessions } = setup();
    await service.add('token', attempt({ kind: 'mock', startedAt: NOW.getTime() - 20 * 3_600_000, usedMs: 601_000, limitMs: 120 * 60_000 }), NOW);
    expect(sessions[0]).toMatchObject({ usedSeconds: 601, durationMinutes: 120 });
  });

  it('saves a paper once, however often it is sent', async () => {
    const { service, sessions, tx } = setup();
    await service.add('token', attempt(), NOW);
    expect(await service.add('token', attempt(), NOW)).toEqual({ saved: true });
    expect(sessions).toHaveLength(1);
    tx.examSession.findUnique.mockResolvedValueOnce(null);
    tx.examSession.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('twice', { code: 'P2002', clientVersion: '6' }));
    expect(await service.add('token', attempt(), NOW)).toEqual({ saved: true });
  });

  it('takes nothing it cannot check', async () => {
    const { service, sessions, results } = setup();
    // Another question's option, and a question that is not on the paper.
    await service.add('token', attempt({ questions: ['q1', 'q1', 'gone'], answers: { q1: 'q2-b', q2: 'q2-b' } }), NOW);
    expect(results[0]).toMatchObject({ totalQuestions: 1, correct: 0, unanswered: 1 });
    expect(await service.add('token', attempt({ id: 'e'.repeat(32), questions: ['gone'] }), NOW)).toEqual({ saved: false });
    expect(sessions).toHaveLength(1);
  });

  it('puts impossible dates right', async () => {
    const { service, sessions } = setup();
    await service.add('token', attempt({ startedAt: 8e15, submittedAt: 8e15 }), NOW);
    await service.add('token', attempt({ id: 'e'.repeat(32), startedAt: 0, submittedAt: 0 }), NOW);
    expect(sessions[0].submittedAt).toEqual(NOW);
    expect(sessions[1].submittedAt).toEqual(new Date(NOW.getTime() - 365 * 24 * 60 * 60_000));
  });

  it('stops for a removed device', async () => {
    const { service, devices, sessions } = setup();
    devices.find.mockRejectedValueOnce(new Error('removed'));
    await expect(service.add('old', attempt(), NOW)).rejects.toThrow('removed');
    expect(sessions).toHaveLength(0);
  });
});
