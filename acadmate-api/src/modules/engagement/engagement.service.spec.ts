import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EngagementService } from './engagement.service';
import { letterSentBeforeTracking } from '../auth/email-templates';

type Row = { userId: string; letter: string };
type User = { id: string; email: string; name: string; plan: 'FREE' | 'PREMIUM'; lastReminderAt: Date | null };

const student = (over: Partial<User> = {}): User => ({
  id: 'u1', email: 'u1@example.com', name: 'Ada', plan: 'FREE', lastReminderAt: null, ...over,
});

function setup(users: User[], rows: Row[] = []) {
  const queue = [users];
  const lastReminder = new Map(users.map((u) => [u.id, u.lastReminderAt]));
  // Like Prisma, a write does nothing until it is awaited or put in a transaction.
  const lazy = (run: () => unknown) => ({ then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok) });
  const prisma = {
    $queryRaw: async () => queue.shift() ?? [],
    $transaction: (ops: PromiseLike<unknown>[]) => Promise.all(ops),
    blogPost: { findMany: async () => [] },
    user: {
      update: ({ where, data }: { where: { id: string }; data: { lastReminderAt: Date | null } }) =>
        lazy(() => lastReminder.set(where.id, data.lastReminderAt)),
    },
    studentLetter: {
      findMany: async ({ where }: { where: { userId: string } }) => rows.filter((r) => r.userId === where.userId),
      create: ({ data }: { data: Row }) => lazy(() => rows.push(data)),
      deleteMany: ({ where }: { where: Row }) =>
        lazy(() => {
          const i = rows.findIndex((r) => r.userId === where.userId && r.letter === where.letter);
          if (i >= 0) rows.splice(i, 1);
        }),
    },
  };
  const sendReminder = jest.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined);
  const settings = { getEmailReminders: async () => ({ enabled: true, dailyLimit: 1 }) };
  const service = new EngagementService(prisma as never, { isReady: true, sendReminder } as never, settings as never);
  return { service, sendReminder, rows, lastReminder };
}

describe('sendReminderBatch', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-tests';
    // Sends are spaced out in real use; don't wait here.
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
      setImmediate(fn);
      return 0;
    }) as never);
  });

  it('records the letter it sends', async () => {
    const { service, sendReminder, rows } = setup([student()]);
    expect((await service.sendReminderBatch()).sent).toBe(1);
    expect(rows).toEqual([{ userId: 'u1', letter: sendReminder.mock.calls[0][2] }]);
  });

  it('works out the last letter sent before tracking, and does not repeat it', async () => {
    const sentAt = new Date('2026-12-10T09:00:00Z');
    const old = letterSentBeforeTracking('u1', 'FREE', sentAt);
    const { service, sendReminder, rows } = setup([student({ lastReminderAt: sentAt })]);
    await service.sendReminderBatch();
    expect(sendReminder.mock.calls[0][2]).not.toBe(old);
    expect(rows.map((r) => r.letter)).toEqual([old, sendReminder.mock.calls[0][2]]);
  });

  it('undoes the record when Gmail is out of quota, so the letter can go another day', async () => {
    const { service, sendReminder, rows, lastReminder } = setup([student()]);
    sendReminder.mockRejectedValue(new Error('429 quota exceeded'));
    expect((await service.sendReminderBatch()).stoppedEarly).toBe(true);
    expect(rows).toEqual([]);
    expect(lastReminder.get('u1')).toBeNull();
  });
});
