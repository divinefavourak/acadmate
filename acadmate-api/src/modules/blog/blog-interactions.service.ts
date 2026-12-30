import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BlogReactionType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ipHash } from '../../common/utils/ip-hash';

export const REACTION_TYPES: BlogReactionType[] = ['LIKE', 'LOVE', 'FIRE', 'INSIGHTFUL'];
export const MAX_COMMENT_LENGTH = 2_000;

// Guest reactions allowed on one post or comment from one IP. Loose on purpose:
// phones on the same mobile network often share an address.
export const MAX_GUEST_REACTIONS_PER_IP = 20;

/** Who is asking: a signed-in user, a guest's browser, or both (just signed in). */
export interface Viewer {
  userId?: string;
  visitorId?: string;
}

export interface ReactionSummary {
  counts: Record<BlogReactionType, number>;
  mine: BlogReactionType | null;
}

type ReactionRow = { type: BlogReactionType; reactorKey: string };

const PARENT_GONE = 'The comment you are replying to is no longer there.';

const userKey = (id: string) => `u:${id}`;
const guestKey = (id: string) => `g:${id}`;

function viewerKeys({ userId, visitorId }: Viewer): string[] {
  return [...(userId ? [userKey(userId)] : []), ...(visitorId ? [guestKey(visitorId)] : [])];
}

function emptyCounts(): Record<BlogReactionType, number> {
  return { LIKE: 0, LOVE: 0, FIRE: 0, INSIGHTFUL: 0 };
}

/** The account's reaction wins; before it has one, the guest reaction left in this browser. */
function pickMine(rows: ReactionRow[], viewer: Viewer): BlogReactionType | null {
  for (const key of viewerKeys(viewer)) {
    const row = rows.find((r) => r.reactorKey === key);
    if (row) return row.type;
  }
  return null;
}

const COMMENT_SELECT = {
  id: true,
  parentId: true,
  body: true,
  editedAt: true,
  deletedAt: true,
  createdAt: true,
  author: { select: { id: true, name: true, role: true, studentProfile: { select: { avatarConfig: true } } } },
} satisfies Prisma.BlogCommentSelect;

const THREAD_SELECT = {
  ...COMMENT_SELECT,
  replies: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: COMMENT_SELECT },
} satisfies Prisma.BlogCommentSelect;

const makeCursor = (c: { createdAt: Date; id: string }) => `${c.createdAt.toISOString()}_${c.id}`;

function parseCursor(cursor: string): { createdAt: Date; id: string } {
  const split = cursor.indexOf('_');
  const createdAt = new Date(cursor.slice(0, split));
  const id = cursor.slice(split + 1);
  if (split < 0 || !id || Number.isNaN(createdAt.getTime())) throw new BadRequestException('Invalid cursor');
  return { createdAt, id };
}

type CommentRow = Prisma.BlogCommentGetPayload<{ select: typeof COMMENT_SELECT }>;

@Injectable()
export class BlogInteractionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // ── Reactions ─────────────────────────────────────────────────────────────

  async getPostReactions(slug: string, viewer: Viewer): Promise<ReactionSummary> {
    return this.postSummary(await this.publishedPostId(slug), viewer);
  }

  async setPostReaction(slug: string, type: BlogReactionType | null, viewer: Viewer & { ip: string }) {
    const postId = await this.publishedPostId(slug);
    const { key, guest } = this.reactor(viewer);

    await this.prisma.$transaction(async (tx) => {
      // A guest who signed in: their old row goes, so they aren't counted twice.
      if (viewer.userId && viewer.visitorId) {
        await tx.blogReaction.deleteMany({ where: { postId, reactorKey: guestKey(viewer.visitorId) } });
      }
      if (!type) {
        await tx.blogReaction.deleteMany({ where: { postId, reactorKey: key } });
        return;
      }
      if (guest) {
        await this.lockGuestCap(tx, postId, guest.ipHash);
        const others = await tx.blogReaction.count({
          where: { postId, ipHash: guest.ipHash, reactorKey: { not: key } },
        });
        this.assertUnderGuestCap(others);
      }
      await tx.blogReaction.upsert({
        where: { postId_reactorKey: { postId, reactorKey: key } },
        create: { postId, type, reactorKey: key, userId: viewer.userId ?? null, ipHash: guest?.ipHash ?? null },
        update: { type },
      });
    });

    return this.postSummary(postId, viewer);
  }

  async setCommentReaction(commentId: string, type: BlogReactionType | null, viewer: Viewer & { ip: string }) {
    await this.liveComment(commentId);
    const { key, guest } = this.reactor(viewer);

    await this.prisma.$transaction(async (tx) => {
      if (viewer.userId && viewer.visitorId) {
        await tx.blogCommentReaction.deleteMany({ where: { commentId, reactorKey: guestKey(viewer.visitorId) } });
      }
      if (!type) {
        await tx.blogCommentReaction.deleteMany({ where: { commentId, reactorKey: key } });
        return;
      }
      if (guest) {
        await this.lockGuestCap(tx, commentId, guest.ipHash);
        const others = await tx.blogCommentReaction.count({
          where: { commentId, ipHash: guest.ipHash, reactorKey: { not: key } },
        });
        this.assertUnderGuestCap(others);
      }
      await tx.blogCommentReaction.upsert({
        where: { commentId_reactorKey: { commentId, reactorKey: key } },
        create: { commentId, type, reactorKey: key, userId: viewer.userId ?? null, ipHash: guest?.ipHash ?? null },
        update: { type },
      });
    });

    return (await this.commentSummaries([commentId], viewer)).get(commentId)!;
  }

  // ── Comments ──────────────────────────────────────────────────────────────

  /**
   * Pages by cursor, not offset: a comment added or deleted while someone reads
   * must not make the next page repeat or skip one.
   *
   * `focus` is a comment someone followed a link to. When its thread isn't on
   * this page, it comes back separately as `focused`.
   */
  async listComments(slug: string, page: { limit: number; cursor?: string; focus?: string }, viewer: Viewer) {
    const after = page.cursor ? parseCursor(page.cursor) : null;
    const postId = await this.publishedPostId(slug);
    const [rows, total] = await Promise.all([
      this.prisma.blogComment.findMany({
        where: {
          postId,
          parentId: null,
          ...(after
            ? { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1, // one extra tells us whether there is another page
        select: THREAD_SELECT,
      }),
      this.prisma.blogComment.count({ where: { postId, deletedAt: null } }),
    ]);

    const threads = rows.slice(0, page.limit);
    const last = threads.at(-1);
    const { focus } = page;
    const onPage = !focus || threads.some((t) => t.id === focus || t.replies.some((r) => r.id === focus));
    const focused = onPage
      ? null
      : await this.prisma.blogComment.findFirst({
          where: { postId, parentId: null, OR: [{ id: focus }, { replies: { some: { id: focus } } }] },
          select: THREAD_SELECT,
        });

    const all = focused ? [focused, ...threads] : threads;
    const ids = all.flatMap((t) => [t.id, ...t.replies.map((r) => r.id)]);
    const reactions = await this.commentSummaries(ids, viewer);
    const presentThread = ({ replies, ...comment }: (typeof threads)[number]) => ({
      ...this.present(comment, reactions.get(comment.id)),
      replies: replies.map((r) => this.present(r, reactions.get(r.id))),
    });
    return {
      comments: threads.map(presentThread),
      focused: focused && presentThread(focused),
      total,
      nextCursor: last && rows.length > page.limit ? makeCursor(last) : null,
    };
  }

  async createComment(
    slug: string,
    author: { id: string; role: string },
    dto: { body: string; parentId?: string },
  ) {
    const body = this.cleanBody(dto.body);
    const post = await this.publishedPost(slug);

    let parentAuthorId: string | null = null;
    if (dto.parentId) {
      const parent = await this.prisma.blogComment.findUnique({
        where: { id: dto.parentId },
        select: { postId: true, parentId: true, deletedAt: true, authorId: true },
      });
      if (!parent || parent.postId !== post.id || parent.deletedAt) {
        throw new BadRequestException(PARENT_GONE);
      }
      if (parent.parentId) throw new BadRequestException('You can only reply to a top-level comment.');
      parentAuthorId = parent.authorId;
    }

    const comment = await this.prisma.blogComment
      .create({
        data: { postId: post.id, authorId: author.id, body, parentId: dto.parentId ?? null },
        select: COMMENT_SELECT,
      })
      .catch((err: unknown) => {
        // The parent was deleted between the check above and this insert.
        if (dto.parentId && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
          throw new BadRequestException(PARENT_GONE);
        }
        throw err;
      });
    await this.notifications.blogCommentPosted({
      commentId: comment.id,
      post,
      author: { ...author, name: comment.author.name },
      parentAuthorId,
    });
    return { comment: this.present(comment) };
  }

  async editComment(id: string, userId: string, rawBody: string) {
    const body = this.cleanBody(rawBody);
    const existing = await this.liveComment(id);
    if (existing.authorId !== userId) throw new ForbiddenException('You can only edit your own comments.');

    const comment = await this.prisma.blogComment.update({
      where: { id },
      data: { body, editedAt: new Date() },
      select: COMMENT_SELECT,
    });
    const reactions = await this.commentSummaries([id], { userId });
    return { comment: this.present(comment, reactions.get(id)) };
  }

  /**
   * A comment with replies becomes a "deleted" placeholder so the replies stay;
   * otherwise the row goes. When the last reply under a placeholder goes, so
   * does the placeholder.
   */
  async deleteComment(id: string, user: { id: string; role: string }) {
    const isAdmin = user.role === 'ADMIN';
    // Admins can clean up under an unpublished post too.
    const comment = await this.liveComment(id, { anyPost: isAdmin });
    if (!isAdmin && comment.authorId !== user.id) {
      throw new ForbiddenException('You can only delete your own comments.');
    }

    return this.prisma.$transaction(async (tx) => {
      // Locks the thread's top comment. A reply being posted finishes first and is
      // counted, and two last replies deleted at once both see the result.
      await tx.$queryRaw`SELECT id FROM blog_comments WHERE id = ${comment.parentId ?? id} FOR UPDATE`;
      const replies = await tx.blogComment.count({ where: { parentId: id } });
      if (replies > 0) {
        await tx.blogComment.update({ where: { id }, data: { deletedAt: new Date() } });
        // Removing the row takes its reports along; a placeholder's must be closed.
        await tx.blogCommentReport.updateMany({
          where: { commentId: id, resolvedAt: null },
          data: { resolvedAt: new Date() },
        });
        return { deleted: true, placeholder: true };
      }
      await tx.blogComment.deleteMany({ where: { id } });
      if (comment.parentId) {
        await tx.blogComment.deleteMany({
          where: { id: comment.parentId, deletedAt: { not: null }, replies: { none: {} } },
        });
      }
      return { deleted: true, placeholder: false };
    });
  }

  /** Admin → Blog → Comments. */
  async listAllComments(page: { limit: number; offset: number; reportedOnly?: boolean }) {
    const where: Prisma.BlogCommentWhereInput = {
      deletedAt: null,
      ...(page.reportedOnly ? { reports: { some: { resolvedAt: null } } } : {}),
    };
    const [comments, total] = await Promise.all([
      this.prisma.blogComment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit,
        skip: page.offset,
        select: {
          id: true,
          parentId: true,
          body: true,
          editedAt: true,
          createdAt: true,
          author: { select: { id: true, name: true } },
          post: { select: { slug: true, title: true, publishedAt: true } },
          reports: {
            where: { resolvedAt: null },
            orderBy: { createdAt: 'asc' },
            select: { id: true, reason: true, note: true, reporter: { select: { name: true } } },
          },
        },
      }),
      this.prisma.blogComment.count({ where }),
    ]);
    return { comments, total, limit: page.limit, offset: page.offset };
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  /** The same "is it public" test as BlogService.getPublicBySlug. */
  private async publishedPost(slug: string) {
    const post = await this.prisma.blogPost.findFirst({
      where: { slug, publishedAt: { not: null, lte: new Date() } },
      select: { id: true, slug: true, title: true },
    });
    if (!post) throw new NotFoundException('Post not found');
    return post;
  }

  private async publishedPostId(slug: string): Promise<string> {
    return (await this.publishedPost(slug)).id;
  }

  private async liveComment(id: string, opts: { anyPost?: boolean } = {}) {
    const comment = await this.prisma.blogComment.findFirst({
      where: {
        id,
        deletedAt: null,
        ...(opts.anyPost ? {} : { post: { publishedAt: { not: null, lte: new Date() } } }),
      },
      select: { id: true, authorId: true, parentId: true },
    });
    if (!comment) throw new NotFoundException('Comment not found');
    return comment;
  }

  private reactor(viewer: Viewer & { ip: string }): { key: string; guest?: { ipHash: string } } {
    if (viewer.userId) return { key: userKey(viewer.userId) };
    if (!viewer.visitorId) throw new BadRequestException('visitorId is required when signed out.');
    return { key: guestKey(viewer.visitorId), guest: { ipHash: ipHash(viewer.ip) } };
  }

  /**
   * Makes guests on one IP take turns on one item until the transaction ends, so
   * requests at the same moment can't all count the same number and pass.
   */
  private async lockGuestCap(tx: Prisma.TransactionClient, itemId: string, hash: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${itemId}:${hash}`}, 0))`;
  }

  private assertUnderGuestCap(others: number) {
    if (others >= MAX_GUEST_REACTIONS_PER_IP) {
      throw new ForbiddenException('Too many guest reactions from this network. Sign in to react.');
    }
  }

  private cleanBody(body: string): string {
    const trimmed = body.trim();
    if (!trimmed) throw new BadRequestException('Comment cannot be blank');
    return trimmed;
  }

  private async postSummary(postId: string, viewer: Viewer): Promise<ReactionSummary> {
    const keys = viewerKeys(viewer);
    const [groups, own] = await Promise.all([
      this.prisma.blogReaction.groupBy({ by: ['type'], where: { postId }, _count: { _all: true } }),
      keys.length
        ? this.prisma.blogReaction.findMany({
            where: { postId, reactorKey: { in: keys } },
            select: { type: true, reactorKey: true },
          })
        : [],
    ]);
    const counts = emptyCounts();
    for (const g of groups) counts[g.type] = g._count._all;
    return { counts, mine: pickMine(own, viewer) };
  }

  private async commentSummaries(ids: string[], viewer: Viewer): Promise<Map<string, ReactionSummary>> {
    const summaries = new Map<string, ReactionSummary>(ids.map((id) => [id, { counts: emptyCounts(), mine: null }]));
    if (ids.length === 0) return summaries;

    const keys = viewerKeys(viewer);
    const [groups, own]: [
      { commentId: string; type: BlogReactionType; _count: { _all: number } }[],
      (ReactionRow & { commentId: string })[],
    ] = await Promise.all([
      this.prisma.blogCommentReaction.groupBy({
        by: ['commentId', 'type'],
        where: { commentId: { in: ids } },
        _count: { _all: true },
      }),
      keys.length
        ? this.prisma.blogCommentReaction.findMany({
            where: { commentId: { in: ids }, reactorKey: { in: keys } },
            select: { commentId: true, type: true, reactorKey: true },
          })
        : [],
    ]);
    for (const g of groups) summaries.get(g.commentId)!.counts[g.type] = g._count._all;
    for (const [id, summary] of summaries) {
      summary.mine = pickMine(own.filter((r) => r.commentId === id), viewer);
    }
    return summaries;
  }

  /** What the public sees. A deleted comment keeps its place but not its words or author. */
  private present(comment: CommentRow, reactions: ReactionSummary = { counts: emptyCounts(), mine: null }) {
    const { deletedAt, author, ...rest } = comment;
    if (deletedAt) {
      return {
        ...rest,
        deleted: true,
        body: null,
        author: null,
        editedAt: null,
        reactions: { counts: emptyCounts(), mine: null },
      };
    }
    return {
      ...rest,
      deleted: false,
      reactions,
      author: {
        id: author.id,
        name: author.name,
        isTeam: author.role === 'ADMIN',
        // The cartoon avatar only. An uploaded photo stays off this public page.
        avatarConfig: author.studentProfile?.avatarConfig ?? null,
      },
    };
  }
}
