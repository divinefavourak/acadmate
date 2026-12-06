import { describe, expect, it, jest } from '@jest/globals';
import { AdminQuestionsService } from './admin-questions.service';

const asyncMock = () => jest.fn<(...args: never[]) => Promise<unknown>>();

// Three selected questions; q2 is flagged.
function setup() {
  const flagged = new Set(['q2']);
  const prisma = {
    question: {
      updateMany: asyncMock().mockImplementation(async ({ where }: { where: { id: { in: string[] }; isFlagged?: boolean } }) => ({
        count: where.id.in.filter((id) => where.isFlagged === undefined || flagged.has(id) === where.isFlagged).length,
      })),
      count: asyncMock().mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.filter((id) => flagged.has(id)).length,
      ),
    },
    adminActivityLog: { create: asyncMock().mockResolvedValue({}) },
  };
  const cache = { delByPrefix: asyncMock().mockResolvedValue(undefined) };
  return { service: new AdminQuestionsService(prisma as never, cache as never, { changed: jest.fn() } as never), prisma };
}

describe('AdminQuestionsService.bulkPublish', () => {
  it('publishes only unflagged questions and reports the flagged ones it skipped', async () => {
    const { service, prisma } = setup();
    const result = await service.bulkPublish('admin', ['q1', 'q2', 'q3'], true);

    expect(result).toEqual({ updated: 2, skippedFlagged: 1 });
    const where = (prisma.question.updateMany.mock.calls[0][0] as { where: unknown }).where;
    expect(where).toEqual({ id: { in: ['q1', 'q2', 'q3'] }, isFlagged: false });
  });

  it('unpublishes every selected question, flagged or not', async () => {
    const { service, prisma } = setup();
    const result = await service.bulkPublish('admin', ['q1', 'q2', 'q3'], false);

    expect(result).toEqual({ updated: 3, skippedFlagged: 0 });
    const where = (prisma.question.updateMany.mock.calls[0][0] as { where: unknown }).where;
    expect(where).toEqual({ id: { in: ['q1', 'q2', 'q3'] } });
  });
});
