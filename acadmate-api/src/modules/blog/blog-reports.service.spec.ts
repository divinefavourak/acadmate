import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BlogReportsService } from './blog-reports.service';

const asyncMock = (value?: unknown) => jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue(value);

function setup() {
  const prisma = {
    blogComment: { findFirst: asyncMock({ authorId: 'ada', post: { title: 'Hello' } }) },
    blogCommentReport: { createMany: asyncMock({ count: 1 }), count: asyncMock(1), updateMany: asyncMock({ count: 2 }) },
    adminNotification: { create: asyncMock({}) },
    $queryRaw: asyncMock([]),
    $transaction: jest.fn((run: (tx: unknown) => unknown): unknown => run(prisma)),
  };
  return { service: new BlogReportsService(prisma as never), prisma };
}

describe('BlogReportsService', () => {
  it('alerts the admins on the first open report only', async () => {
    const { service, prisma } = setup();
    await service.report('c1', 'bola', { reason: 'SPAM' });
    expect(prisma.adminNotification.create).toHaveBeenCalledTimes(1);

    prisma.blogCommentReport.count.mockResolvedValue(2);
    await service.report('c1', 'chi', { reason: 'ABUSE' });
    expect(prisma.adminNotification.create).toHaveBeenCalledTimes(1);
  });

  it('ignores a second report by the same person', async () => {
    const { service, prisma } = setup();
    prisma.blogCommentReport.createMany.mockResolvedValue({ count: 0 });
    await expect(service.report('c1', 'bola', { reason: 'SPAM' })).resolves.toEqual({ reported: true });
    expect(prisma.adminNotification.create).not.toHaveBeenCalled();
  });

  it('refuses your own comment, and one that is gone', async () => {
    const { service, prisma } = setup();
    await expect(service.report('c1', 'ada', { reason: 'SPAM' })).rejects.toThrow(BadRequestException);
    prisma.blogComment.findFirst.mockResolvedValue(null);
    await expect(service.report('c1', 'bola', { reason: 'SPAM' })).rejects.toThrow(NotFoundException);
    expect(prisma.blogCommentReport.createMany).not.toHaveBeenCalled();
  });

  it('dismisses only open reports', async () => {
    const { service, prisma } = setup();
    expect(await service.dismiss('c1')).toEqual({ dismissed: 2 });
    expect(prisma.blogCommentReport.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { commentId: 'c1', resolvedAt: null } }),
    );
  });
});
