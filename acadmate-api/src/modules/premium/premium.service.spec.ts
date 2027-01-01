import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PremiumService } from './premium.service';
import { oneYearAfter, premiumDate, renewalStage, unusedMs } from './premium-time';

type Row = Record<string, unknown> & { id: string };

// A small in-memory stand-in for the Prisma calls the service makes.
const num = (v: unknown) => (v instanceof Date ? v.getTime() : v);
function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as Record<string, unknown>[]).some((w) => matches(row, w));
    const v = row[key] ?? null;
    if (cond === null || cond instanceof Date || typeof cond !== 'object') return num(v) === num(cond);
    return Object.entries(cond as Record<string, unknown>).every(([op, x]) => {
      if (op === 'not') return num(v) !== num(x);
      if (op === 'in') return (x as unknown[]).includes(v);
      if (v === null) return false;
      const [a, b] = [num(v) as number, num(x) as number];
      return op === 'gt' ? a > b : op === 'gte' ? a >= b : op === 'lte' ? a <= b : a < b;
    });
  });
}
function table(rows: Row[]) {
  const find = (where: Record<string, unknown>) => rows.filter((r) => matches(r, where));
  return {
    findUnique: async ({ where }: { where: Record<string, unknown> }) => (find(where)[0] ? { ...find(where)[0] } : null),
    findMany: async ({ where }: { where: Record<string, unknown> }) => find(where).map((r) => ({ ...r })),
    update: async ({ where, data }: { where: Record<string, unknown>; data: object }) => Object.assign(find(where)[0], data),
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
      const hit = find(where);
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    },
  };
}

const NOW = new Date('2027-01-01T09:00:00Z');
const at = (iso: string) => new Date(`${iso}T09:00:00Z`);

function setup(user: Partial<Row> = {}, tokenIds = ['a', 'b', 'c']) {
  const u: Row = {
    id: 'u1', name: 'Ada', email: 'ada@example.com', deliveryEmail: null,
    plan: 'FREE', premiumUntil: null, premiumNotice: null, ...user,
  };
  const tokens: Row[] = tokenIds.map((id) => ({ id, usedById: 'u1', revokedAt: null, premiumFrom: null, premiumTo: null }));
  const db = { $queryRaw: async () => [], user: table([u]), accessToken: table(tokens) };
  const prisma = { ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db) };
  const send = jest.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined);
  const service = new PremiumService(
    prisma as never,
    { isReady: true, sendPremiumNotice: send } as never,
    { getPaymentDetails: async () => ({ priceNaira: 3000 }) } as never,
  );
  return { service, tx: db as never, u, tokens, send };
}

describe('premium dates', () => {
  it('adds a calendar year, including from 29 February', () => {
    expect(oneYearAfter(NOW)).toEqual(at('2028-01-01'));
    expect(oneYearAfter(at('2028-02-29'))).toEqual(at('2029-03-01'));
  });

  it('shows the Nigerian date', () => {
    expect(premiumDate(new Date('2027-12-31T23:30:00Z'))).toBe('1 January 2028');
  });

  it('works out the unused part of a code', () => {
    const code = { premiumFrom: at('2027-01-01'), premiumTo: at('2027-01-11') };
    const day = 86_400_000;
    expect(unusedMs(code, at('2026-12-01'))).toBe(10 * day);
    expect(unusedMs(code, at('2027-01-04'))).toBe(7 * day);
    expect(unusedMs(code, at('2027-02-01'))).toBe(0);
    expect(unusedMs({ premiumFrom: null, premiumTo: null }, NOW)).toBeNull();
  });

  it('picks the email for the time left', () => {
    expect(renewalStage(at('2027-03-01'), NOW)).toBeNull();
    expect(renewalStage(at('2027-01-31'), NOW)).toBe(30);
    expect(renewalStage(at('2027-01-08'), NOW)).toBe(7);
    expect(renewalStage(NOW, NOW)).toBe(0);
  });
});

describe('adding a year', () => {
  it('starts today for a Free student', async () => {
    const { service, tx, u } = setup();
    expect(await service.addYear(tx, 'u1', 'a', NOW)).toEqual({ until: at('2028-01-01'), renewal: false });
    expect(u).toMatchObject({ plan: 'PREMIUM', premiumUntil: at('2028-01-01') });
  });

  it('adds after the current end date when renewing early', async () => {
    const { service, tx, u } = setup({ plan: 'PREMIUM', premiumUntil: at('2027-06-01'), premiumNotice: 30 });
    expect((await service.addYear(tx, 'u1', 'a', NOW)).renewal).toBe(true);
    expect(u).toMatchObject({ premiumUntil: at('2028-06-01'), premiumNotice: null });
  });

  it('starts today when the last year is over, even before the hourly job has run', async () => {
    const { service, tx, u } = setup({ plan: 'PREMIUM', premiumUntil: at('2026-12-31') });
    await service.addYear(tx, 'u1', 'a', NOW);
    expect(u.premiumUntil).toEqual(at('2028-01-01'));
  });

  it('never puts an end date on Premium that has none', async () => {
    const { service, tx, u } = setup({ plan: 'PREMIUM' });
    await expect(service.addYear(tx, 'u1', 'a', NOW)).rejects.toThrow('no end date');
    expect(u.premiumUntil).toBeNull();
  });
});

describe('revoking and reactivating', () => {
  it('ends Premium when it was the only code', async () => {
    const { service, tx, u } = setup();
    await service.addYear(tx, 'u1', 'a', NOW);
    await service.revokeCode(tx, 'a', at('2027-02-01'));
    expect(u).toMatchObject({ plan: 'FREE', premiumUntil: at('2027-02-01'), premiumNotice: 0 });
  });

  it('keeps the year another code paid for, in either order', async () => {
    for (const code of ['a', 'b']) {
      const { service, tx, u } = setup();
      await service.addYear(tx, 'u1', 'a', NOW);
      await service.addYear(tx, 'u1', 'b', NOW);
      await service.revokeCode(tx, code, NOW);
      expect(u.plan).toBe('PREMIUM');
      expect(Math.abs((u.premiumUntil as Date).getTime() - at('2028-01-01').getTime())).toBeLessThanOrEqual(86_400_000);
    }
  });

  it('moves later codes up, so revoking those afterwards is right too', async () => {
    const { service, tx, u, tokens } = setup();
    for (const id of ['a', 'b', 'c']) await service.addYear(tx, 'u1', id, NOW);
    await service.revokeCode(tx, 'a', NOW);
    expect(tokens[1].premiumFrom).toEqual(NOW);
    await service.revokeCode(tx, 'b', at('2027-07-01'));
    expect(u.plan).toBe('PREMIUM');
    expect(tokens[2].premiumFrom).toEqual(at('2027-07-01'));
    await service.revokeCode(tx, 'c', at('2027-08-01'));
    expect(u).toMatchObject({ plan: 'FREE', premiumUntil: at('2027-08-01') });
  });

  it('uses the dates as they are once it holds the student, not as first read', async () => {
    const { service, tx, tokens } = setup({}, ['a', 'b', 'c', 'd']);
    for (const id of ['a', 'b', 'c', 'd']) await service.addYear(tx, 'u1', id, NOW);
    // Another revoke (of a) finishes while the revoke of b is waiting for the student's row.
    const lock = service.lock.bind(service);
    jest.spyOn(service, 'lock').mockImplementationOnce(async (...args) => {
      await service.revokeCode(tx, 'a', at('2027-07-01'));
      return lock(...args);
    });
    await service.revokeCode(tx, 'b', at('2027-07-01'));
    expect(tokens[2].premiumFrom).toEqual(at('2027-07-01'));
    expect(tokens[3].premiumFrom).toEqual(tokens[2].premiumTo);
  });

  it('gives back exactly what was left', async () => {
    const { service, tx, u } = setup();
    await service.addYear(tx, 'u1', 'a', NOW);
    await service.revokeCode(tx, 'a', at('2027-12-22')); // 10 days left
    await service.reactivateCode(tx, 'a', at('2028-03-01'));
    expect(u).toMatchObject({ plan: 'PREMIUM', premiumUntil: at('2028-03-11') });
  });

  it('refuses to revoke twice, or to reactivate a used-up code', async () => {
    const { service, tx } = setup();
    await service.addYear(tx, 'u1', 'a', NOW);
    await service.revokeCode(tx, 'a', at('2028-02-01'));
    await expect(service.revokeCode(tx, 'a', at('2028-02-01'))).rejects.toThrow('already revoked');
    await expect(service.reactivateCode(tx, 'a', at('2028-02-02'))).rejects.toThrow('already over');
  });

  it('handles codes from before yearly pricing', async () => {
    const { service, tx, u } = setup({ plan: 'PREMIUM' });
    await service.revokeCode(tx, 'a', NOW);
    expect(u).toMatchObject({ plan: 'FREE', premiumUntil: null });
    await service.reactivateCode(tx, 'a', NOW);
    expect(u).toMatchObject({ plan: 'PREMIUM', premiumUntil: at('2028-01-01') });
  });
});

describe('ending and existing students', () => {
  it('ends only Premium whose date has passed', async () => {
    const ended = setup({ plan: 'PREMIUM', premiumUntil: NOW });
    expect(await ended.service.endExpired(NOW)).toBe(1);
    expect(ended.u.plan).toBe('FREE');
    for (const premiumUntil of [null, at('2027-01-02')]) {
      const s = setup({ plan: 'PREMIUM', premiumUntil });
      expect(await s.service.endExpired(NOW)).toBe(0);
      expect(s.u.plan).toBe('PREMIUM');
    }
  });

  it('gives existing students one year, once', async () => {
    const { service, u, tokens } = setup({ plan: 'PREMIUM' }, ['a']);
    expect(await service.startYearlyForExisting(NOW)).toBe(1);
    expect(u).toMatchObject({ premiumUntil: at('2028-01-01'), premiumNotice: 366 });
    expect(tokens[0]).toMatchObject({ premiumFrom: NOW, premiumTo: at('2028-01-01') });
    expect(await service.startYearlyForExisting(at('2027-05-01'))).toBe(0);
    expect(u.premiumUntil).toEqual(at('2028-01-01'));
  });
});

describe('emails', () => {
  beforeEach(() => {
    // Sends are spaced out in real use; don't wait here.
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
      setImmediate(fn);
      return 0;
    }) as never);
  });

  it('sends each stage once', async () => {
    const { service, send } = setup({ plan: 'PREMIUM', premiumUntil: at('2027-02-10') });
    for (let day = 0; day < 60; day++) await service.sendRenewalReminders(new Date(NOW.getTime() + day * 86_400_000));
    expect(send.mock.calls.map((c) => c[2])).toEqual([30, 7, 0]);
  });

  it('skips the earlier emails when time is already short', async () => {
    const { service, send } = setup({ plan: 'PREMIUM', premiumUntil: at('2027-01-04') });
    await service.sendRenewalReminders(NOW);
    expect(send.mock.calls.map((c) => c[2])).toEqual([7]);
  });

  it('does not say "ended" to someone whose payment was revoked', async () => {
    const { service, tx, send } = setup();
    await service.addYear(tx, 'u1', 'a', NOW);
    await service.revokeCode(tx, 'a', at('2027-02-01'));
    await service.sendRenewalReminders(at('2027-02-02'));
    expect(send).not.toHaveBeenCalled();
  });

  it('tries again after a failure that never reached Gmail, but not after a timeout', async () => {
    const { service, send, u } = setup({ plan: 'PREMIUM' });
    await service.startYearlyForExisting(NOW);
    send.mockRejectedValueOnce(Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }));
    expect(await service.sendYearlyChangeEmails()).toBe(0);
    expect(u.premiumNotice).toBe(366);
    send.mockRejectedValueOnce(Object.assign(new Error('socket timeout'), { code: 'ETIMEDOUT' }));
    await service.sendYearlyChangeEmails();
    expect(u.premiumNotice).toBe(365);
  });

  it('emails about the yearly change once, and retries after a quota stop', async () => {
    const { service, send, u } = setup({ plan: 'PREMIUM' });
    await service.startYearlyForExisting(NOW);
    send.mockRejectedValueOnce(new Error('429 quota exceeded'));
    expect(await service.sendYearlyChangeEmails()).toBe(0);
    expect(u.premiumNotice).toBe(366);
    expect(await service.sendYearlyChangeEmails()).toBe(1);
    expect(await service.sendYearlyChangeEmails()).toBe(0);
  });
});
