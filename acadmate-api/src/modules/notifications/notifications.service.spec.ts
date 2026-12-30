import { describe, expect, it, jest } from '@jest/globals';
import { NotificationsService } from './notifications.service';

const asyncMock = (value?: unknown) => jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue(value);

function setup({ ready = true, enabled = true } = {}) {
  const prisma = { userNotification: { create: asyncMock({}) }, adminNotification: { create: asyncMock({}) } };
  const push = { isReady: ready, sendToUser: asyncMock({}) };
  const settings = { getPushSettings: asyncMock({ enabled }) };
  return { service: new NotificationsService(prisma as never, push as never, settings as never), prisma, push };
}

const event = (over: object = {}) => ({
  commentId: 'c2',
  post: { slug: 'hello', title: 'Hello' },
  author: { id: 'bola', role: 'STUDENT', name: 'Bola' },
  parentAuthorId: 'ada' as string | null,
  ...over,
});
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('NotificationsService.blogCommentPosted', () => {
  it('tells the parent’s author, in the app and by push, and the admins', async () => {
    const { service, prisma, push } = setup();
    await service.blogCommentPosted(event());
    await settle();

    const { data } = prisma.userNotification.create.mock.calls[0][0] as { data: unknown };
    expect(data).toMatchObject({ userId: 'ada', actorId: 'bola', url: '/blog/hello#comment-c2' });
    expect(push.sendToUser).toHaveBeenCalledWith('ada', expect.objectContaining({ url: '/blog/hello#comment-c2' }));
    expect(prisma.adminNotification.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a reply to yourself', { parentAuthorId: 'bola' }],
    ['a top-level comment', { parentAuthorId: null }],
  ])('sends no student notification for %s', async (_name, over) => {
    const { service, prisma, push } = setup();
    await service.blogCommentPosted(event(over));
    await settle();
    expect(prisma.userNotification.create).not.toHaveBeenCalled();
    expect(push.sendToUser).not.toHaveBeenCalled();
  });

  it('does not alert admins about an admin’s own comment', async () => {
    const { service, prisma } = setup();
    await service.blogCommentPosted(event({ author: { id: 'boss', role: 'ADMIN', name: 'Boss' } }));
    expect(prisma.adminNotification.create).not.toHaveBeenCalled();
    expect(prisma.userNotification.create).toHaveBeenCalledTimes(1);
  });

  it.each([{ ready: false }, { enabled: false }])('skips push when it is off (%o)', async (opts) => {
    const { service, push } = setup(opts);
    await service.blogCommentPosted(event());
    await settle();
    expect(push.sendToUser).not.toHaveBeenCalled();
  });

  it('never throws, so the comment still posts', async () => {
    const { service, prisma, push } = setup();
    prisma.userNotification.create.mockRejectedValue(new Error('db down'));
    push.sendToUser.mockRejectedValue(new Error('push down'));
    await expect(service.blogCommentPosted(event())).resolves.toBeUndefined();
    await settle();
  });
});
