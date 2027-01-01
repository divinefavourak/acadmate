import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { UploadService } from '../upload/upload.service';
import { openPack, PackContents, sealPack } from './pack-file';
import { loadPackImage } from './pack-images';
import { PacksService } from './packs.service';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const CLOUD = 'https://res.cloudinary.com/demo/image/upload/a.png';
process.env.CLOUDINARY_CLOUD_NAME = 'demo';
const upload = new UploadService();

function respond(status: number, type = 'image/png') {
  return jest.spyOn(global, 'fetch').mockImplementation(async () => new Response('bytes', { status, headers: { 'content-type': type } }));
}
afterEach(() => {
  jest.restoreAllMocks();
});

describe('pack file', () => {
  const contents: PackContents = {
    format: 1, subject: { id: 's', code: 'PHY', name: 'Physics' }, topics: [], prose: [], questions: [], images: {},
  };

  it('opens with its key', () => {
    const { key, data } = sealPack(contents);
    expect(openPack(data, key)).toEqual(contents);
    expect(data.includes('Physics')).toBe(false);
  });

  it('will not open with another key, or after a change', () => {
    const { key, data } = sealPack(contents);
    expect(() => openPack(data, sealPack(contents).key)).toThrow();
    data[data.length - 1] ^= 1;
    expect(() => openPack(data, key)).toThrow();
  });
});

describe('pack pictures', () => {
  it('takes embedded pictures and our uploads', async () => {
    respond(200);
    expect(await loadPackImage(PNG, upload)).toMatchObject({ type: 'image/png' });
    expect(await loadPackImage(CLOUD, upload)).toMatchObject({ type: 'image/png' });
  });

  it('never fetches any other address', async () => {
    const fetch = respond(200);
    for (const url of ['http://localhost:3001/x.png', 'http://169.254.169.254/', 'https://res.cloudinary.com.evil.test/a.png', 'https://evil.test/a.png', CLOUD.replace('demo', 'other-cloud')]) {
      expect(await loadPackImage(url, upload)).toBeNull();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('gives up on a missing picture but fails on a temporary error', async () => {
    respond(404);
    expect(await loadPackImage(CLOUD, upload)).toBeNull();
    respond(503);
    await expect(loadPackImage(CLOUD, upload)).rejects.toThrow('503');
  });
});

describe('building packs', () => {
  const option = (label: string, isCorrect: boolean) => ({ id: label, label, text: label, isCorrect });
  const question = (id: string, over: object = {}) => ({
    id, text: `Question ${id}`, imageUrl: null, year: 2024, school: null, examType: 'JAMB', difficulty: 'MEDIUM', topicId: null, proseTextId: null,
    options: [option('A', true), option('B', false)], explanation: { text: 'Because' }, ...over,
  });

  function setup(rows: object[]) {
    const packs: Record<string, any>[] = [];
    const prisma = {
      subject: { findMany: async () => [{ id: 's', code: 'PHY', name: 'Physics' }] },
      topic: { findMany: async () => [] },
      question: { findMany: async () => rows },
      questionPack: {
        findFirst: async () => packs[packs.length - 1] ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => packs.push(data),
        deleteMany: async ({ where }: { where: { version: { lte: number } } }) => {
          for (let i = packs.length - 1; i >= 0; i--) if (packs[i].version <= where.version.lte) packs.splice(i, 1);
        },
      },
      $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
    };
    return { service: new PacksService(prisma as never, upload), packs, rows };
  }

  it('leaves out broken questions and puts pictures inside', async () => {
    const { service, packs } = setup([
      question('ok'),
      question('picture', { imageUrl: PNG }),
      question('bad-picture', { imageUrl: 'https://evil.test/a.png' }),
      question('two-answers', { options: [option('A', true), option('B', true)] }),
      question('no-answer', { options: [option('A', false), option('B', false)] }),
    ]);
    await service.buildAll();
    expect(packs[0]).toMatchObject({ version: 1, questionCount: 2, leftOut: 1 });
    const contents = openPack(packs[0].data, packs[0].key);
    expect(contents.questions.map((q) => q.id)).toEqual(['ok', 'picture']);
    expect(contents.images[contents.questions[1].image!].type).toBe('image/png');
  });

  it('makes a new version only when something changed, and keeps two', async () => {
    const { service, packs, rows } = setup([question('1')]);
    await service.buildAll();
    expect((await service.buildAll())?.unchanged).toBe(1);
    expect(packs).toHaveLength(1);
    for (const id of ['2', '3']) {
      rows.push(question(id));
      await service.buildAll();
    }
    expect(packs.map((p) => p.version)).toEqual([2, 3]);
  });

  it('looks again for a picture that was missing', async () => {
    const { service, packs } = setup([question('1', { imageUrl: CLOUD })]);
    respond(404);
    await service.buildAll();
    expect((await service.buildAll())?.unchanged).toBe(1); // still missing: no new version
    respond(200);
    await service.buildAll();
    expect(packs[packs.length - 1]).toMatchObject({ version: 2, questionCount: 1, leftOut: 0 });
  });

  it('keeps the old pack when pictures cannot be downloaded right now', async () => {
    const { service, packs, rows } = setup([question('1')]);
    await service.buildAll();
    respond(503);
    rows.push(question('2', { imageUrl: CLOUD }));
    expect((await service.buildAll())?.failed).toHaveLength(1);
    expect(packs.map((p) => p.version)).toEqual([1]);
  });
});
