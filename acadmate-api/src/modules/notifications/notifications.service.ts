import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PushPayload, PushService } from '../push/push.service';
import { SettingsService } from '../settings/settings.service';

export interface BlogCommentEvent {
  commentId: string;
  post: { slug: string; title: string };
  author: { id: string; role: string; name: string | null };
  /** Who wrote the comment being replied to; null for a top-level comment. */
  parentAuthorId: string | null;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly settings: SettingsService,
  ) {}

  async list(userId: string) {
    const [notifications, unreadCount] = await Promise.all([
      this.prisma.userNotification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, type: true, message: true, url: true, readAt: true, createdAt: true },
      }),
      this.unreadCount(userId),
    ]);
    return { notifications, unreadCount };
  }

  unreadCount(userId: string) {
    return this.prisma.userNotification.count({ where: { userId, readAt: null } });
  }

  async markAllRead(userId: string) {
    await this.prisma.userNotification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }

  /**
   * Tells the admins about a new comment, and the parent comment's author about
   * a reply. Never throws: the comment is already posted, and that matters more.
   */
  async blogCommentPosted(event: BlogCommentEvent): Promise<void> {
    const { commentId, post, author, parentAuthorId } = event;
    const url = `/blog/${post.slug}#comment-${commentId}`;
    const name = author.name?.trim() || 'Someone';
    const replyTo = parentAuthorId && parentAuthorId !== author.id ? parentAuthorId : null;
    const replyMessage = `${name} replied to your comment on “${post.title}”`;

    try {
      await Promise.all([
        author.role !== 'ADMIN' &&
          this.prisma.adminNotification.create({
            data: {
              type: 'BLOG_COMMENT',
              triggeredById: author.id,
              message: `${name} commented on “${post.title}”`,
              url,
            },
          }),
        replyTo &&
          this.prisma.userNotification.create({
            data: { userId: replyTo, type: 'BLOG_REPLY', message: replyMessage, url, actorId: author.id, commentId },
          }),
      ]);
    } catch (err) {
      this.logger.warn(`Notifications failed for blog comment ${commentId}: ${String(err)}`);
    }

    // Not awaited: a slow push service must not hold up the comment.
    if (replyTo) {
      void this.sendPush(replyTo, {
        title: 'New reply to your comment',
        body: replyMessage,
        url,
        tag: `blog-reply-${commentId}`,
      });
    }
  }

  private async sendPush(userId: string, payload: PushPayload): Promise<void> {
    try {
      if (!this.push.isReady || !(await this.settings.getPushSettings()).enabled) return;
      await this.push.sendToUser(userId, payload);
    } catch (err) {
      this.logger.warn(`Push failed for user ${userId}: ${String(err)}`);
    }
  }
}
