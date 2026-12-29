import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { SettingsService } from '../settings/settings.service';
import { letterSentBeforeTracking, pickNextLetter, reminderVariantsFor, type BlogTeaser } from '../auth/email-templates';
import { unsubscribeUrl } from '../../common/utils/unsubscribe-token';

type Plan = 'FREE' | 'PREMIUM';
type Candidate = { id: string; email: string; name: string | null; plan: Plan; lastReminderAt: Date | null };

// Who can get a reminder, and how often.
const NEW_USER_GRACE_DAYS = 3; // let new sign-ups settle in first
const INACTIVE_DAYS = 5; // only nudge people who haven't practised lately
const COOLDOWN_DAYS = 14; // at most one reminder a fortnight per person
const AFTER_CAMPAIGN_DAYS = 7; // no letter in the week after an admin-written email
const FREE_SHARE = 0.8; // most of the batch goes to Free users
const SEND_GAP_MS = 1500; // pace sends so Gmail doesn't see a burst

const BLOG_POSTS_PER_EMAIL = 2; // latest posts shown under each letter

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ReminderRunResult {
  enabled: boolean;
  picked: number;
  sent: number;
  failed: number;
  stoppedEarly: boolean;
}

/**
 * Occasional practice reminders. Once a day it picks a small random batch of
 * students who have gone quiet and emails each one a letter they haven't had
 * before; a student who has had them all is left alone until there's a new one. Random
 * selection plus a fortnight cooldown spreads a small daily allowance over the
 * whole user base, which is the point: Gmail caps sends per day.
 */
@Injectable()
export class EngagementService {
  private readonly logger = new Logger(EngagementService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
  ) {}

  async sendReminderBatch(): Promise<ReminderRunResult> {
    const { enabled, dailyLimit } = await this.settings.getEmailReminders();
    const result: ReminderRunResult = { enabled, picked: 0, sent: 0, failed: 0, stoppedEarly: false };
    if (!enabled || dailyLimit === 0 || !this.mail.isReady || this.running) return result;

    this.running = true;
    try {
      const batch = await this.pickBatch(dailyLimit);
      result.picked = batch.length;
      if (batch.length === 0) return result;
      const posts = await this.latestBlogPosts();

      for (const user of batch) {
        const variant = pickNextLetter(user.id, user.plan, await this.lettersReceived(user));
        if (!variant) continue; // nothing new for them
        // Claim each person just before their send, not the whole batch up front:
        // if the run stops early, the people never reached stay eligible.
        // Claiming before (not after) the send means a crash can't email anyone twice.
        await this.prisma.$transaction([
          this.setLastReminder(user.id, new Date()),
          this.prisma.studentLetter.create({ data: { userId: user.id, letter: variant } }),
        ]);
        try {
          await this.mail.sendReminder(user.email, user.name, variant, unsubscribeUrl(user.id), posts);
          result.sent++;
        } catch (err) {
          result.failed++;
          const message = err instanceof Error ? err.message : String(err);
          this.logger.warn(`Reminder failed for user ${user.id}: ${message}`);
          // Out of daily quota: this send didn't happen and every further one
          // would fail too. Undo this person's claim and stop.
          // Any other failure keeps the claim, so a bad address isn't retried daily.
          if (/quota|rate limit|429/i.test(message)) {
            await this.prisma.$transaction([
              this.setLastReminder(user.id, user.lastReminderAt),
              this.prisma.studentLetter.deleteMany({ where: { userId: user.id, letter: variant } }),
            ]);
            result.stoppedEarly = true;
            break;
          }
        }
        await sleep(SEND_GAP_MS);
      }
      this.logger.log(`Reminders: ${JSON.stringify(result)}`);
      return result;
    } finally {
      this.running = false;
    }
  }

  /**
   * Letters this student has already been sent. Someone last written to before
   * letters were recorded has no rows yet, so their last one is worked out and saved.
   */
  private async lettersReceived(user: Candidate): Promise<Set<string>> {
    const rows = await this.prisma.studentLetter.findMany({ where: { userId: user.id }, select: { letter: true } });
    if (rows.length > 0 || !user.lastReminderAt) return new Set(rows.map((r) => r.letter));
    const letter = letterSentBeforeTracking(user.id, user.plan, user.lastReminderAt);
    await this.prisma.studentLetter.create({ data: { userId: user.id, letter, sentAt: user.lastReminderAt } });
    return new Set([letter]);
  }

  /** Mostly Free users, some Premium; if one group runs short the other fills the gap. */
  private async pickBatch(limit: number): Promise<Candidate[]> {
    const freeWanted = Math.ceil(limit * FREE_SHARE);
    const free = await this.candidates('FREE', freeWanted);
    const premium = await this.candidates('PREMIUM', limit - free.length);
    const short = limit - free.length - premium.length;
    const topUp = short > 0 ? await this.candidates('FREE', short, free.map((u) => u.id)) : [];
    return [...free, ...topUp, ...premium].slice(0, limit);
  }

  private async candidates(plan: Plan, limit: number, excludeIds: string[] = []): Promise<Candidate[]> {
    const letters = reminderVariantsFor(plan);
    if (limit <= 0 || letters.length === 0) return [];
    const exclude = excludeIds.length ? Prisma.sql`AND u.id NOT IN (${Prisma.join(excludeIds)})` : Prisma.empty;
    return this.prisma.$queryRaw<Candidate[]>`
      SELECT u.id, COALESCE(NULLIF(u."deliveryEmail", ''), u.email) AS email, u.name, u.plan::text AS plan, u."lastReminderAt"
      FROM users u
      WHERE u.role::text = 'STUDENT'
        AND u.plan::text = ${plan}
        AND u."emailOptOut" = false
        AND COALESCE(NULLIF(u."deliveryEmail", ''), u.email) <> ''
        AND u."createdAt" < now() - make_interval(days => ${NEW_USER_GRACE_DAYS}::int)
        AND (u."lastReminderAt" IS NULL OR u."lastReminderAt" < now() - make_interval(days => ${COOLDOWN_DAYS}::int))
        AND NOT EXISTS (
          SELECT 1 FROM email_campaign_recipients r
          WHERE r."userId" = u.id AND r."sentAt" > now() - make_interval(days => ${AFTER_CAMPAIGN_DAYS}::int)
        )
        AND NOT EXISTS (
          SELECT 1 FROM exam_sessions e
          WHERE e."userId" = u.id AND e."createdAt" > now() - make_interval(days => ${INACTIVE_DAYS}::int)
        )
        AND (
          SELECT count(*) FROM student_letters l
          WHERE l."userId" = u.id AND l.letter IN (${Prisma.join(letters)})
        ) < ${letters.length}::int
        ${exclude}
      ORDER BY random()
      LIMIT ${limit}`;
  }

  /**
   * The newest published posts, for the "From the blog" block. Uses the blog's
   * own rule for "published". A failure here only drops the block.
   */
  async latestBlogPosts(): Promise<BlogTeaser[]> {
    try {
      return await this.prisma.blogPost.findMany({
        where: { publishedAt: { not: null, lte: new Date() } },
        orderBy: { publishedAt: 'desc' },
        take: BLOG_POSTS_PER_EMAIL,
        select: { slug: true, title: true, excerpt: true },
      });
    } catch (err) {
      this.logger.warn(`Couldn't load blog posts for reminders: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  private setLastReminder(userId: string, at: Date | null) {
    return this.prisma.user.update({ where: { id: userId }, data: { lastReminderAt: at } });
  }

  /** Sets the opt-out flag. Returns false for an unknown user. */
  async unsubscribe(userId: string): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({ where: { id: userId }, data: { emailOptOut: true } });
    if (count) this.logger.log(`User ${userId} unsubscribed from reminders`);
    return count > 0;
  }
}
