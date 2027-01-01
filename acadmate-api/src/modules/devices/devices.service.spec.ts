import { generateKeyPairSync } from 'crypto';
import { publicKeyOf, readPass } from '../licences/licence-file';
import { DevicesService, hasPremium, MAX_DEVICES } from './devices.service';

const NOW = new Date('2027-01-01T12:00:00Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const { privateKey } = generateKeyPairSync('ed25519');
const APP = { deviceName: 'My PC', platform: 'windows' };

type Row = Record<string, any>;
const matches = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => (v?.lt ? row[k] < v.lt : row[k] === v));

function table(rows: Row[], extra: (row: Row) => Row = () => ({})) {
  let next = 0;
  const find = (where: Row) => rows.filter((r) => matches(r, where));
  return {
    create: async ({ data }: Row) => void rows.push({ id: `id${next++}`, removedAt: null, ...data }),
    findUnique: async ({ where }: Row) => { const r = find(where)[0]; return r ? { ...r, ...extra(r) } : null; },
    findMany: async ({ where }: Row) => find(where),
    count: async ({ where }: Row) => find(where).length,
    update: async ({ where, data }: Row) => Object.assign(find(where)[0], data),
    updateMany: async ({ where, data }: Row) => { const hit = find(where); hit.forEach((r) => Object.assign(r, data)); return { count: hit.length }; },
    deleteMany: async ({ where }: Row) => { const hit = find(where); hit.forEach((r) => rows.splice(rows.indexOf(r), 1)); return { count: hit.length }; },
  };
}

function setup(user: Row = {}) {
  const student = { id: 'u1', name: 'Ada', plan: 'FREE', premiumUntil: null, ...user };
  const prisma: Row = { appLinkRequest: table([]), appDevice: table([], () => ({ user: student })), $queryRaw: async () => [] };
  prisma.$transaction = (fn: (tx: Row) => unknown) => fn(prisma);
  const service = new DevicesService(prisma as never, { require: () => privateKey } as never);
  const linkOne = async () => {
    const started = await service.start(APP, NOW);
    await service.link('u1', started.code, NOW);
    return started.secret;
  };
  return { service, linkOne, student };
}

describe('DevicesService', () => {
  it('links an app once its code is typed, however it is typed', async () => {
    const { service } = setup();
    const { code, secret } = await service.start(APP, NOW);
    expect(code).toMatch(/^[B-Z2-9]{4}-[B-Z2-9]{4}$/);
    expect((await service.poll(secret, NOW)).status).toBe('waiting');
    const typed = ` ${code.toLowerCase().replace('-', ' ')} `;
    expect(await service.preview(typed, NOW)).toEqual({ deviceName: 'My PC', platform: 'windows' });
    await service.link('u1', typed, NOW);
    expect((await service.poll(secret, NOW)).status).toBe('linked');
    await expect(service.link('u1', code, NOW)).rejects.toThrow('isn’t right'); // a code works once
  });

  it('refuses a code that has run out', async () => {
    const { service } = setup();
    const { code, secret } = await service.start(APP, NOW);
    expect((await service.poll(secret, later(11))).status).toBe('expired');
    await expect(service.link('u1', code, later(11))).rejects.toThrow('run out');
  });

  it('allows two devices, and another after one is removed', async () => {
    const { service, linkOne } = setup();
    const first = await linkOne();
    await linkOne();
    await expect(linkOne()).rejects.toMatchObject({ response: { error: 'DEVICE_LIMIT' } });
    const { devices } = await service.list('u1');
    expect(devices).toHaveLength(MAX_DEVICES);
    await expect(service.remove('someone-else', devices[0].id)).rejects.toThrow('isn’t linked');
    await service.remove('u1', devices[0].id);
    await expect(service.find(first, NOW)).rejects.toMatchObject({ response: { error: 'DEVICE_REMOVED' } });
    expect((await service.poll(first, NOW)).status).toBe('removed');
    await linkOne();
  });

  it('signs a 30-day pass with the plan the student has now', async () => {
    const { service, linkOne, student } = setup({ plan: 'PREMIUM', premiumUntil: later(60) });
    const secret = await linkOne();
    const read = async (at: Date) => readPass((await service.pass(secret, at)).pass, publicKeyOf(privateKey));
    expect(await read(NOW)).toMatchObject({
      userId: 'u1', plan: 'PREMIUM', premiumUntil: later(60).toISOString(), validUntil: '2027-01-31T12:00:00.000Z',
    });
    expect(await read(later(61))).toMatchObject({ plan: 'FREE', premiumUntil: null });
    expect(hasPremium({ ...student, premiumUntil: null } as never, NOW)).toBe(true);
  });
});
