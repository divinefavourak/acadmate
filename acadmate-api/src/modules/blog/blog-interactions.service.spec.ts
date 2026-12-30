import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BlogInteractionsService, MAX_GUEST_REACTIONS_PER_IP } from './blog-interactions.service';

const asyncMock = (value?: unknown) => jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue(value);

const VISITOR = '5f0c2f0e-7d0a-4a53-9a5e-0d6a3c1b2e4f';
const ADA = { id: 'ada', role: 'STUDENT' };
const COMMENT = {
  id: 'c1', parentId: null, body: 'hello', editedAt: null, deletedAt: null, createdAt: new Date(),
  author: { id: 'ada', name: 'Ada', role: 'STUDENT', studentProfile: { avatarConfig: { sex: 'woman' } } },
};

function setup() {
  const reactions = () => ({
    deleteMany: asyncMock({ count: 0 }),
    count: asyncMock(0),
    upsert: asyncMock({}),
    groupBy: asyncMock([]),
    findMany: asyncMock([]),
  });
  const prisma = {
    blogPost: { findFirst: asyncMock({ id: 'p1', slug: 'post', title: 'Post' }) },
    blogReaction: reactions(),
    blogCommentReaction: reactions(),
    blogComment: {
      findFirst: asyncMock({ id: 'c1', authorId: 'ada', parentId: null }),
      findUnique: asyncMock(),
      findMany: asyncMock([]),
      count: asyncMock(0),
      create: asyncMock(COMMENT),
      update: asyncMock(COMMENT),
      deleteMany: asyncMock({ count: 1 }),
    },
    blogCommentReport: { updateMany: asyncMock({ count: 0 }) },
    $queryRaw: asyncMock([]),
    $executeRaw: asyncMock(0),
    $transaction: jest.fn((run: (tx: unknown) => unknown): unknown => run(prisma)),
  };
  const notifications = { blogCommentPosted: asyncMock() };
  return { service: new BlogInteractionsService(prisma as never, notifications as never), prisma, notifications };
}

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
});

describe('reactions', () => {
  it('stores one row per person, so another emoji replaces the first', async () => {
    const { service, prisma } = setup();
    await service.setPostReaction('post', 'FIRE', { userId: 'ada', ip: '1.1.1.1' });

    expect(prisma.blogReaction.upsert).toHaveBeenCalledWith({
      where: { postId_reactorKey: { postId: 'p1', reactorKey: 'u:ada' } },
      create: { postId: 'p1', type: 'FIRE', reactorKey: 'u:ada', userId: 'ada', ipHash: null },
      update: { type: 'FIRE' },
    });
  });

  it('clears the reaction when the type is null', async () => {
    const { service, prisma } = setup();
    await service.setPostReaction('post', null, { visitorId: VISITOR, ip: '1.1.1.1' });

    expect(prisma.blogReaction.deleteMany).toHaveBeenCalledWith({
      where: { postId: 'p1', reactorKey: `g:${VISITOR}` },
    });
    expect(prisma.blogReaction.upsert).not.toHaveBeenCalled();
  });

  it('drops the guest reaction once that person reacts signed in', async () => {
    const { service, prisma } = setup();
    await service.setPostReaction('post', 'LIKE', { userId: 'ada', visitorId: VISITOR, ip: '1.1.1.1' });

    expect(prisma.blogReaction.deleteMany).toHaveBeenCalledWith({
      where: { postId: 'p1', reactorKey: `g:${VISITOR}` },
    });
    expect(prisma.blogReaction.upsert).toHaveBeenCalledTimes(1);
  });

  it('shows the guest reaction as mine until the account has its own', async () => {
    const { service, prisma } = setup();
    const guestRow = { type: 'LOVE', reactorKey: `g:${VISITOR}` };
    prisma.blogReaction.findMany.mockResolvedValue([guestRow]);
    expect((await service.getPostReactions('post', { userId: 'ada', visitorId: VISITOR })).mine).toBe('LOVE');

    prisma.blogReaction.findMany.mockResolvedValue([guestRow, { type: 'FIRE', reactorKey: 'u:ada' }]);
    expect((await service.getPostReactions('post', { userId: 'ada', visitorId: VISITOR })).mine).toBe('FIRE');
  });

  it('needs a visitorId from guests, and never stores their IP', async () => {
    const { service, prisma } = setup();
    await expect(service.setPostReaction('post', 'LIKE', { ip: '1.1.1.1' })).rejects.toThrow(BadRequestException);

    await service.setPostReaction('post', 'LIKE', { visitorId: VISITOR, ip: '1.1.1.1' });
    const { create } = prisma.blogReaction.upsert.mock.calls[0][0] as { create: { ipHash: string } };
    expect(create.ipHash).toBeTruthy();
    expect(JSON.stringify(create)).not.toContain('1.1.1.1');
  });

  it.each(['post', 'comment'] as const)('caps guest reactions per IP on a %s, but not signed-in ones', async (kind) => {
    const { service, prisma } = setup();
    const table = kind === 'post' ? prisma.blogReaction : prisma.blogCommentReaction;
    table.count.mockResolvedValue(MAX_GUEST_REACTIONS_PER_IP);
    const react = (viewer: { userId?: string; visitorId?: string }) =>
      kind === 'post'
        ? service.setPostReaction('post', 'LIKE', { ...viewer, ip: '1.1.1.1' })
        : service.setCommentReaction('c1', 'LIKE', { ...viewer, ip: '1.1.1.1' });

    await expect(react({ visitorId: VISITOR })).rejects.toThrow(ForbiddenException);
    await expect(react({ userId: 'ada' })).resolves.toBeDefined();
  });

  it('404s on a post that is not published', async () => {
    const { service, prisma } = setup();
    prisma.blogPost.findFirst.mockResolvedValue(null);
    await expect(service.getPostReactions('draft', {})).rejects.toThrow(NotFoundException);
    await expect(service.createComment('draft', ADA, { body: 'hi' })).rejects.toThrow(NotFoundException);
  });
});

describe('comments', () => {
  it('trims the body and refuses a blank one', async () => {
    const { service, prisma } = setup();
    await service.createComment('post', ADA, { body: '  hello \n' });
    expect((prisma.blogComment.create.mock.calls[0][0] as { data: unknown }).data).toEqual({
      postId: 'p1', authorId: 'ada', body: 'hello', parentId: null,
    });
    await expect(service.createComment('post', ADA, { body: '   ' })).rejects.toThrow(BadRequestException);
  });

  it.each([
    ['a reply', { postId: 'p1', parentId: 'c0', deletedAt: null }],
    ['a deleted comment', { postId: 'p1', parentId: null, deletedAt: new Date() }],
    ['a comment on another post', { postId: 'p2', parentId: null, deletedAt: null }],
    ['a missing comment', null],
  ])('refuses a reply to %s', async (_name, parent) => {
    const { service, prisma } = setup();
    prisma.blogComment.findUnique.mockResolvedValue(parent);
    await expect(service.createComment('post', ADA, { body: 'hi', parentId: 'x' })).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.blogComment.create).not.toHaveBeenCalled();
  });

  it('withholds the words and author of a deleted comment, but keeps its replies', async () => {
    const { service, prisma } = setup();
    prisma.blogComment.findMany.mockResolvedValue([
      { ...COMMENT, body: 'rude', deletedAt: new Date(), replies: [{ ...COMMENT, id: 'c2', parentId: 'c1' }] },
    ]);
    const { comments } = await service.listComments('post', { limit: 20 }, {});

    expect(comments[0]).toMatchObject({ deleted: true, body: null, author: null });
    expect(JSON.stringify(comments[0])).not.toContain('rude');
    expect(comments[0].replies[0]).toMatchObject({ id: 'c2', deleted: false, body: 'hello' });
  });

  it('passes the parent’s author on, so they can be told about a reply', async () => {
    const { service, prisma, notifications } = setup();
    prisma.blogComment.findUnique.mockResolvedValue({ postId: 'p1', parentId: null, deletedAt: null, authorId: 'bola' });
    await service.createComment('post', ADA, { body: 'hi', parentId: 'c0' });
    expect(notifications.blogCommentPosted).toHaveBeenCalledWith(
      expect.objectContaining({ commentId: 'c1', parentAuthorId: 'bola' }),
    );
  });

  it('returns a linked thread separately only when it is not on the page', async () => {
    const { service, prisma } = setup();
    prisma.blogComment.findMany.mockResolvedValue([{ ...COMMENT, replies: [] }]);
    prisma.blogComment.findFirst.mockResolvedValue({ ...COMMENT, id: 'old', replies: [] });
    const page = { limit: 20 };

    expect((await service.listComments('post', { ...page, focus: 'c1' }, {})).focused).toBeNull();
    expect((await service.listComments('post', { ...page, focus: 'old' }, {})).focused).toMatchObject({ id: 'old' });
  });

  it('shows a commenter’s name and avatar, and marks the team, but never their role', async () => {
    const { service, prisma } = setup();
    const boss = { id: 'boss', name: 'Boss', role: 'ADMIN', studentProfile: null };
    prisma.blogComment.findMany.mockResolvedValue([
      { ...COMMENT, replies: [{ ...COMMENT, id: 'c2', author: boss }] },
    ]);
    const [thread] = (await service.listComments('post', { limit: 20 }, {})).comments;
    expect(thread.author).toEqual({ id: 'ada', name: 'Ada', isTeam: false, avatarConfig: { sex: 'woman' } });
    expect(thread.replies[0].author).toEqual({ id: 'boss', name: 'Boss', isTeam: true, avatarConfig: null });
  });

  it('hands back a cursor only when there is another page, and continues after it', async () => {
    const { service, prisma } = setup();
    const createdAt = new Date('2026-01-02T03:04:05.678Z');
    const row = (id: string) => ({ ...COMMENT, id, createdAt, replies: [] });
    prisma.blogComment.findMany.mockResolvedValue([row('c3'), row('c2'), row('c1')]);

    const first = await service.listComments('post', { limit: 2 }, {});
    expect(first.comments.map((c) => c.id)).toEqual(['c3', 'c2']);
    expect(first.nextCursor).toBe('2026-01-02T03:04:05.678Z_c2');

    prisma.blogComment.findMany.mockResolvedValue([row('c1')]);
    const second = await service.listComments('post', { limit: 2, cursor: first.nextCursor! }, {});
    expect(second.nextCursor).toBeNull();
    const { where } = prisma.blogComment.findMany.mock.calls[1][0] as { where: { OR: unknown } };
    expect(where.OR).toEqual([{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: 'c2' } }]);

    await expect(service.listComments('post', { limit: 2, cursor: 'nope' }, {})).rejects.toThrow(BadRequestException);
  });

  it('lets only the author edit, admins included', async () => {
    const { service } = setup();
    await expect(service.editComment('c1', 'admin', 'new')).rejects.toThrow(ForbiddenException);
    await expect(service.editComment('c1', 'ada', 'new')).resolves.toBeDefined();
  });

  it('lets the author or an admin delete, and nobody else', async () => {
    const { service } = setup();
    await expect(service.deleteComment('c1', { id: 'bola', role: 'STUDENT' })).rejects.toThrow(ForbiddenException);
    await expect(service.deleteComment('c1', { id: 'ada', role: 'STUDENT' })).resolves.toBeDefined();
    await expect(service.deleteComment('c1', { id: 'boss', role: 'ADMIN' })).resolves.toBeDefined();
  });

  it('keeps a placeholder when there are replies, and removes the row when there are none', async () => {
    const { service, prisma } = setup();
    prisma.blogComment.count.mockResolvedValueOnce(2);
    expect(await service.deleteComment('c1', { id: 'ada', role: 'STUDENT' })).toMatchObject({ placeholder: true });
    expect(prisma.blogCommentReport.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.blogComment.deleteMany).not.toHaveBeenCalled();

    expect(await service.deleteComment('c1', { id: 'ada', role: 'STUDENT' })).toMatchObject({ placeholder: false });
    expect(prisma.blogComment.deleteMany).toHaveBeenCalledWith({ where: { id: 'c1' } });
  });
});
