import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BlogReportReason } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export const REPORT_REASONS: BlogReportReason[] = ['SPAM', 'ABUSE', 'OFF_TOPIC', 'OTHER'];

/** Readers flagging comments for the admins. A report never hides a comment by itself. */
@Injectable()
export class BlogReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** One report per person per comment; repeating it changes nothing. */
  async report(commentId: string, reporterId: string, dto: { reason: BlogReportReason; note?: string }) {
    const comment = await this.prisma.blogComment.findFirst({
      where: { id: commentId, deletedAt: null, post: { publishedAt: { not: null, lte: new Date() } } },
      select: { authorId: true, post: { select: { title: true } } },
    });
    if (!comment) throw new NotFoundException('Comment not found');
    if (comment.authorId === reporterId) throw new BadRequestException('You can’t report your own comment.');

    await this.prisma.$transaction(async (tx) => {
      // Locks the comment, so two first reports at once still alert the admins once.
      await tx.$queryRaw`SELECT id FROM blog_comments WHERE id = ${commentId} FOR UPDATE`;
      const { count } = await tx.blogCommentReport.createMany({
        data: [{ commentId, reporterId, reason: dto.reason, note: dto.note?.trim() || null }],
        skipDuplicates: true,
      });
      if (count === 0) return;
      const open = await tx.blogCommentReport.count({ where: { commentId, resolvedAt: null } });
      if (open > 1) return;
      await tx.adminNotification.create({
        data: {
          type: 'BLOG_COMMENT_REPORTED',
          triggeredById: reporterId,
          message: `A comment on “${comment.post.title}” was reported`,
          url: '/admin/blog/comments?filter=reported',
        },
      });
    });
    return { reported: true };
  }

  async dismiss(commentId: string) {
    const { count } = await this.prisma.blogCommentReport.updateMany({
      where: { commentId, resolvedAt: null },
      data: { resolvedAt: new Date() },
    });
    return { dismissed: count };
  }
}
