import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EmailAudience, EmailCampaignStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { SettingsService } from '../settings/settings.service';
import { unsubscribeUrl } from '../../common/utils/unsubscribe-token';
import { mailAddress } from '../../common/utils/mail-address';
import { renderCampaignEmail, type CampaignContent } from './campaign-email';

export interface CampaignInput {
  subject: string;
  preheader?: string | null;
  body: string;
  audience: EmailAudience;
  blogPostId?: string | null;
}

export interface CampaignRunResult {
  sent: number;
  failed: number;
  skipped: number;
  stoppedEarly: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const PER_RUN = 60; // the job runs every 15 minutes; this keeps each run short
const SEND_GAP_MS = 1500; // pace sends so Gmail doesn't see a burst
// Lagos is UTC+1 all year. Nobody gets one of these at 2am.
const SEND_FROM_HOUR = 7;
const SEND_UNTIL_HOUR = 21;

const POST_SELECT = { id: true, slug: true, title: true, excerpt: true, coverImageUrl: true, category: true, publishedAt: true } as const;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Counts = Record<'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED', number>;
const emptyCounts = (): Counts => ({ PENDING: 0, SENT: 0, FAILED: 0, SKIPPED: 0 });

/** Who an audience means. Students only, never anyone who unsubscribed or has no address. */
function audienceWhere(audience: EmailAudience): Prisma.Sql {
  const plan = audience === 'ALL' ? Prisma.empty : Prisma.sql`AND u.plan::text = ${audience}`;
  return Prisma.sql`u.role::text = 'STUDENT'
    AND u."emailOptOut" = false
    AND COALESCE(NULLIF(u."deliveryEmail", ''), u.email) <> ''
    ${plan}`;
}

export function isWithinSendingHours(now = new Date()): boolean {
  const lagosHour = (now.getUTCHours() + 1) % 24;
  return lagosHour >= SEND_FROM_HOUR && lagosHour < SEND_UNTIL_HOUR;
}

/**
 * Emails an admin writes and sends to many students (Admin → Emails).
 *
 * Gmail caps how much one account can send per day, so Send doesn't mail
 * everyone at once. It copies the audience into a recipient list, and
 * sendDueBatch (every 15 minutes, 07:00 to 21:00 Lagos time) works through
 * it, never more than the daily limit in any 24 hours across all campaigns.
 * A large list goes out over a few days. The recipient rows make this safe to
 * stop and restart: a deploy or crash just leaves rows PENDING for the next run.
 */
@Injectable()
export class EmailCampaignsService {
  private readonly logger = new Logger(EmailCampaignsService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
  ) {}

  // ─── Admin: drafts ─────────────────────────────────────────────────────────

  async list() {
    const campaigns = await this.prisma.emailCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        subject: true,
        audience: true,
        status: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
        blogPost: { select: { title: true } },
      },
    });
    const counts = await this.countsFor(campaigns.map((c) => c.id));
    return campaigns.map((c) => ({ ...c, counts: counts.get(c.id) ?? emptyCounts() }));
  }

  async get(id: string) {
    const campaign = await this.prisma.emailCampaign.findUnique({
      where: { id },
      include: { blogPost: { select: POST_SELECT } },
    });
    if (!campaign) throw new NotFoundException('Email not found');
    const counts = await this.countsFor([id]);
    return { ...campaign, counts: counts.get(id) ?? emptyCounts() };
  }

  async create(adminId: string, input: CampaignInput) {
    const data = await this.validated(input);
    return this.prisma.emailCampaign.create({ data: { ...data, createdById: adminId } });
  }

  async update(id: string, input: CampaignInput) {
    const sent = 'Only a draft can be edited. This one has already been sent.';
    await this.requireStatus(id, ['DRAFT'], sent);
    const data = await this.validated(input);
    // Only while it's still a draft: a Send pressed in the meantime wins, so
    // nobody gets a different email from the students before them.
    const { count } = await this.prisma.emailCampaign.updateMany({ where: { id, status: 'DRAFT' }, data });
    if (count === 0) await this.requireStatus(id, ['DRAFT'], sent); // throws: gone, or no longer a draft
    return this.prisma.emailCampaign.findUniqueOrThrow({ where: { id } });
  }

  async remove(id: string) {
    await this.requireStatus(id, ['DRAFT', 'SENT', 'CANCELLED'], 'Stop this email before deleting it.');
    await this.prisma.emailCampaign.delete({ where: { id } });
    return { ok: true };
  }

  /** How many students each audience reaches right now. */
  async audienceSizes(): Promise<Record<EmailAudience, number>> {
    const [all, free, premium] = await Promise.all(
      (['ALL', 'FREE', 'PREMIUM'] as const).map(async (a) => {
        const [row] = await this.prisma.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM users u WHERE ${audienceWhere(a)}`;
        return Number(row.n);
      }),
    );
    return { ALL: all, FREE: free, PREMIUM: premium };
  }

  /** The email as one student would see it, for the composer's preview. */
  async preview(adminId: string, input: CampaignInput) {
    const [content, me] = await Promise.all([this.content(input), this.admin(adminId)]);
    return renderCampaignEmail(content, me.name, unsubscribeUrl(adminId));
  }

  /** Sends the email to the admin asking, unsaved edits included. */
  async sendTest(adminId: string, input: CampaignInput) {
    if (!this.mail.isReady) throw new BadRequestException('Email isn’t configured on the server.');
    const [content, me] = await Promise.all([this.content(input), this.admin(adminId)]);
    const to = mailAddress(me);
    if (!to) throw new BadRequestException('Your account has no email address.');
    const { subject, html } = renderCampaignEmail(content, me.name, unsubscribeUrl(adminId));
    await this.mail.sendCampaign(to, `[Test] ${subject || '(no subject)'}`, html, unsubscribeUrl(adminId));
    return { to };
  }

  // ─── Admin: sending ────────────────────────────────────────────────────────

  /** Freezes the audience into the recipient list and starts the drip. */
  async start(id: string) {
    if (!this.mail.isReady) throw new BadRequestException('Email isn’t configured on the server, so nothing would send.');
    const campaign = await this.requireStatus(id, ['DRAFT'], 'This email has already been sent.');
    // Re-check the saved draft: the post may have been unpublished since.
    await this.validated(campaign);

    const total = await this.prisma.$transaction(async (tx) => {
      const inserted = await tx.$executeRaw`
        INSERT INTO email_campaign_recipients (id, "campaignId", "userId", status)
        SELECT gen_random_uuid()::text, ${id}, u.id, 'PENDING'
        FROM users u
        WHERE ${audienceWhere(campaign.audience)}
        ON CONFLICT ("campaignId", "userId") DO NOTHING`;
      if (inserted === 0) throw new BadRequestException('Nobody is in this audience yet.');
      // Guarded on DRAFT, so two clicks can't both start it.
      const { count } = await tx.emailCampaign.updateMany({
        where: { id, status: 'DRAFT' },
        data: { status: 'SENDING', startedAt: new Date() },
      });
      if (count === 0) throw new ConflictException('This email has already been sent.');
      return inserted;
    });

    this.logger.log(`Campaign ${id} started: ${total} recipient(s)`);
    this.kick();
    return { total };
  }

  async pause(id: string) {
    await this.transition(id, ['SENDING'], 'PAUSED', 'Only an email that is sending can be paused.');
    return this.get(id);
  }

  async resume(id: string) {
    await this.transition(id, ['PAUSED'], 'SENDING', 'Only a paused email can be resumed.');
    this.kick();
    return this.get(id);
  }

  /** Stops for good. Anyone not yet emailed is marked skipped. */
  async cancel(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.emailCampaign.updateMany({
        where: { id, status: { in: ['SENDING', 'PAUSED'] } },
        data: { status: 'CANCELLED', finishedAt: new Date() },
      });
      if (count === 0) throw new ConflictException('Only an email that is sending or paused can be stopped.');
      await tx.emailCampaignRecipient.updateMany({ where: { campaignId: id, status: 'PENDING' }, data: { status: 'SKIPPED' } });
    });
    return this.get(id);
  }

  /** Campaign emails sent in the last 24 hours, across all campaigns. */
  sentInLastDay() {
    return this.prisma.emailCampaignRecipient.count({
      where: { status: 'SENT', sentAt: { gt: new Date(Date.now() - DAY_MS) } },
    });
  }

  // ─── The send job ──────────────────────────────────────────────────────────

  /** Starts a run in the background, so a new or resumed email begins within seconds. */
  private kick() {
    void this.sendDueBatch().catch((err) =>
      this.logger.error('Campaign send run failed', err instanceof Error ? err.stack : String(err)),
    );
  }

  async sendDueBatch(now = new Date()): Promise<CampaignRunResult> {
    const result: CampaignRunResult = { sent: 0, failed: 0, skipped: 0, stoppedEarly: false };
    if (this.running || !this.mail.isReady || !isWithinSendingHours(now)) return result;

    this.running = true;
    try {
      const { dailyLimit } = await this.settings.getEmailCampaigns();
      let budget = Math.min(PER_RUN, dailyLimit - (await this.sentInLastDay()));
      const campaigns = await this.prisma.emailCampaign.findMany({
        where: { status: 'SENDING' },
        orderBy: { startedAt: 'asc' },
        include: { blogPost: { select: POST_SELECT } },
      });

      for (const campaign of campaigns) {
        if (budget <= 0 || result.stoppedEarly) break;
        const content: CampaignContent = { ...campaign, post: campaign.blogPost };
        const batch = await this.prisma.$queryRaw<
          { id: string; userId: string; name: string | null; email: string | null; optOut: boolean | null }[]
        >`
          SELECT r.id, r."userId", u.name, COALESCE(NULLIF(u."deliveryEmail", ''), u.email) AS email, u."emailOptOut" AS "optOut"
          FROM email_campaign_recipients r
          LEFT JOIN users u ON u.id = r."userId"
          WHERE r."campaignId" = ${campaign.id} AND r.status::text = 'PENDING'
          ORDER BY r.id
          LIMIT ${budget}`;

        for (const r of batch) {
          // Paused or stopped from the admin page while this run was going.
          if (!(await this.isSending(campaign.id))) break;
          // Deleted the account, or unsubscribed, after Send was pressed.
          if (!r.email || r.optOut !== false) {
            if (await this.claim(r.id, { status: 'SKIPPED' })) result.skipped++;
            continue;
          }
          // Another API instance may be running too: the 24-hour count is
          // shared, so read it again rather than trusting this run's budget.
          if ((await this.sentInLastDay()) >= dailyLimit) {
            budget = 0;
            break;
          }

          // Claim before sending, as the reminders do: a crash mid-send can't
          // email anyone twice, and only one instance can win a PENDING row.
          if (!(await this.claim(r.id, { status: 'SENT', sentAt: new Date(), error: null }))) continue;
          budget--;
          try {
            const unsubscribe = unsubscribeUrl(r.userId);
            const { subject, html } = renderCampaignEmail(content, r.name, unsubscribe);
            await this.mail.sendCampaign(r.email, subject, html, unsubscribe);
            result.sent++;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            // Out of Gmail's daily quota: this send didn't happen and none after it
            // will. Put the student back in the queue and stop until the next run.
            if (/quota|rate limit|429/i.test(message)) {
              await this.setRecipient(r.id, { status: 'PENDING', sentAt: null });
              result.stoppedEarly = true;
              this.logger.warn(`Campaign sends paused by Gmail's limit: ${message}`);
              break;
            }
            await this.setRecipient(r.id, { status: 'FAILED', sentAt: null, error: message.slice(0, 500) });
            result.failed++;
            this.logger.warn(`Campaign ${campaign.id}: send to user ${r.userId} failed: ${message}`);
          }
          await sleep(SEND_GAP_MS);
        }

        await this.finishIfDone(campaign.id);
      }

      if (result.sent || result.failed || result.skipped) this.logger.log(`Campaign run: ${JSON.stringify(result)}`);
      return result;
    } finally {
      this.running = false;
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private async finishIfDone(id: string) {
    const pending = await this.prisma.emailCampaignRecipient.count({ where: { campaignId: id, status: 'PENDING' } });
    if (pending > 0) return;
    const { count } = await this.prisma.emailCampaign.updateMany({
      where: { id, status: 'SENDING' },
      data: { status: 'SENT', finishedAt: new Date() },
    });
    if (count) this.logger.log(`Campaign ${id} finished`);
  }

  private async isSending(id: string) {
    const c = await this.prisma.emailCampaign.findUnique({ where: { id }, select: { status: true } });
    return c?.status === 'SENDING';
  }

  private setRecipient(id: string, data: Prisma.EmailCampaignRecipientUpdateInput) {
    return this.prisma.emailCampaignRecipient.update({ where: { id }, data });
  }

  /** Moves a recipient out of PENDING. False if someone else already did. */
  private async claim(id: string, data: Prisma.EmailCampaignRecipientUpdateManyMutationInput) {
    const { count } = await this.prisma.emailCampaignRecipient.updateMany({ where: { id, status: 'PENDING' }, data });
    return count === 1;
  }

  private async countsFor(ids: string[]) {
    const map = new Map<string, Counts>();
    if (ids.length === 0) return map;
    const rows = await this.prisma.emailCampaignRecipient.groupBy({
      by: ['campaignId', 'status'],
      where: { campaignId: { in: ids } },
      _count: { _all: true },
    });
    for (const row of rows) {
      const counts = map.get(row.campaignId) ?? emptyCounts();
      counts[row.status] = row._count._all;
      map.set(row.campaignId, counts);
    }
    return map;
  }

  private async requireStatus(id: string, allowed: EmailCampaignStatus[], message: string) {
    const campaign = await this.prisma.emailCampaign.findUnique({ where: { id } });
    if (!campaign) throw new NotFoundException('Email not found');
    if (!allowed.includes(campaign.status)) throw new ConflictException(message);
    return campaign;
  }

  private async transition(id: string, from: EmailCampaignStatus[], to: EmailCampaignStatus, message: string) {
    const { count } = await this.prisma.emailCampaign.updateMany({ where: { id, status: { in: from } }, data: { status: to } });
    if (count === 0) {
      const exists = await this.prisma.emailCampaign.count({ where: { id } });
      if (!exists) throw new NotFoundException('Email not found');
      throw new ConflictException(message);
    }
  }

  /** Trims the input and checks it can be saved: a subject, and a message or a post. */
  private async validated(input: CampaignInput) {
    const subject = input.subject.trim();
    const body = input.body.trim();
    const preheader = input.preheader?.trim() || null;
    const blogPostId = input.blogPostId || null;
    if (!subject) throw new BadRequestException('Add a subject line.');
    if (!body && !blogPostId) throw new BadRequestException('Write a message or pick a blog post to send.');
    if (blogPostId) await this.publishedPost(blogPostId);
    return { subject, body, preheader, audience: input.audience, blogPostId };
  }

  private async content(input: CampaignInput): Promise<CampaignContent> {
    const post = input.blogPostId ? await this.publishedPost(input.blogPostId) : null;
    return { subject: input.subject, preheader: input.preheader, body: input.body, post };
  }

  private async publishedPost(id: string) {
    const post = await this.prisma.blogPost.findUnique({ where: { id }, select: POST_SELECT });
    if (!post) throw new BadRequestException('That blog post no longer exists.');
    if (!post.publishedAt || post.publishedAt > new Date()) {
      throw new BadRequestException('That blog post isn’t published yet. Publish it first, so the link works.');
    }
    return post;
  }

  private async admin(id: string) {
    const me = await this.prisma.user.findUnique({ where: { id }, select: { name: true, email: true, deliveryEmail: true } });
    if (!me) throw new NotFoundException('Account not found');
    return me;
  }
}
