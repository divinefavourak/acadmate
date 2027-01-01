import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { SettingsService } from '../settings/settings.service';
import type { PremiumNotice } from '../auth/email-templates';
import { DAY_MS, oneYearAfter, premiumDate, renewalStage, unusedMs } from './premium-time';

type Tx = Prisma.TransactionClient;

const EMAILS_PER_DAY = 100; // the rest wait for the next day: Gmail caps sends, and password resets share that cap
const ENDED_EMAIL_WINDOW_MS = 7 * DAY_MS; // don't tell someone long after the fact
const SEND_GAP_MS = 1500; // pace sends so Gmail doesn't see a burst
const CHANGE_DUE = 366;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface PremiumState {
  /** Has Premium right now (the hourly job may not have caught up with an end date yet). */
  active: boolean;
  /** Null with active = true: no end date. */
  until: Date | null;
}

/** The only place that changes how long a student has Premium. */
@Injectable()
export class PremiumService {
  private readonly logger = new Logger(PremiumService.name);
  private sending = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
  ) {}

  /** Reads a student's Premium and holds their row until the transaction ends, so two changes can't overlap. */
  async lock(tx: Tx, userId: string, now = new Date()): Promise<PremiumState> {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { plan: true, premiumUntil: true } });
    if (!user) throw new NotFoundException('User not found');
    const active = user.plan === 'PREMIUM' && (!user.premiumUntil || user.premiumUntil > now);
    return { active, until: user.premiumUntil };
  }

  /** Adds a year for a code. Renewing early adds it after the current end date. */
  async addYear(tx: Tx, userId: string, tokenId: string, now = new Date()): Promise<{ until: Date; renewal: boolean }> {
    const state = await this.lock(tx, userId, now);
    const from = this.startOfNewTime(state, now);
    const until = oneYearAfter(from);
    await this.giveTime(tx, userId, tokenId, from, until);
    return { until, renewal: state.until !== null };
  }

  /** Takes back the unused part of a code's time. Later codes move up to fill the gap. */
  async revokeCode(tx: Tx, tokenId: string, now = new Date()): Promise<void> {
    const { token, state } = await this.lockCode(tx, tokenId, now);
    const { count } = await tx.accessToken.updateMany({
      where: { id: tokenId, revokedAt: null, usedById: token.usedById },
      data: { revokedAt: now },
    });
    if (count === 0) throw new BadRequestException('Token is already revoked');
    if (!token.usedById || !state) return;

    const unused = unusedMs(token, now);
    // No dates on the code or the student: from before yearly pricing, so it was all of their Premium.
    const until = unused === null || !state.until ? null : new Date(state.until.getTime() - unused);
    if (until && until > now && state.active) {
      await tx.user.update({ where: { id: token.usedById }, data: { premiumUntil: until } });
      await this.moveLaterCodes(tx, token.usedById, token.premiumTo!, unused!);
      return;
    }
    if (!state.active) return; // already over; nothing to take back
    await tx.user.update({
      where: { id: token.usedById },
      // 0: no "your Premium has ended" email for a revoked payment.
      data: { plan: 'FREE', premiumUntil: state.until ? now : null, premiumNotice: 0 },
    });
  }

  /** Undoes a revoke: gives back what was left at the time. A code from before yearly pricing gives a full year. */
  async reactivateCode(tx: Tx, tokenId: string, now = new Date()): Promise<void> {
    const { token, state } = await this.lockCode(tx, tokenId, now);
    if (!token.revokedAt) throw new BadRequestException('Token is not revoked');
    const { count } = await tx.accessToken.updateMany({
      where: { id: tokenId, revokedAt: { not: null } },
      data: { revokedAt: null },
    });
    if (count === 0) throw new BadRequestException('Token is not revoked');
    if (!token.usedById || !state) return;

    const left = unusedMs(token, token.revokedAt);
    if (left === 0) throw new BadRequestException('This code’s year was already over. Grant a new year by email instead.');
    const from = this.startOfNewTime(state, now);
    const until = left === null ? oneYearAfter(from) : new Date(from.getTime() + left);
    await this.giveTime(tx, token.usedById, tokenId, from, until);
  }

  /** Back to Free once the year is over. No end date means it never runs out. */
  async endExpired(now = new Date()): Promise<number> {
    const { count } = await this.prisma.user.updateMany({
      where: { plan: 'PREMIUM', premiumUntil: { lte: now } },
      data: { plan: 'FREE' },
    });
    if (count > 0) this.logger.log(`Premium ended for ${count} student(s)`);
    return count;
  }

  /** One email per stage (30 days, 7 days, ended) for each year of Premium. */
  async sendRenewalReminders(now = new Date()): Promise<number> {
    const due = await this.prisma.user.findMany({
      where: {
        premiumUntil: { gt: new Date(now.getTime() - ENDED_EMAIL_WINDOW_MS), lte: new Date(now.getTime() + 30 * DAY_MS) },
        OR: [{ premiumNotice: null }, { premiumNotice: { gt: 0 } }],
      },
      orderBy: { premiumUntil: 'asc' },
      select: NOTICE_SELECT,
    });
    const list = due.flatMap((user) => {
      const stage = renewalStage(user.premiumUntil!, now);
      const already = user.premiumNotice !== null && stage !== null && user.premiumNotice <= stage;
      return stage === null || already ? [] : [{ user, notice: stage }];
    });
    return this.sendNotices(list.slice(0, EMAILS_PER_DAY));
  }

  /** The "Premium is now yearly" email, to students the start-yearly-premium script gave a free year. */
  async sendYearlyChangeEmails(): Promise<number> {
    const users = await this.prisma.user.findMany({
      where: { plan: 'PREMIUM', premiumNotice: CHANGE_DUE, premiumUntil: { not: null } },
      orderBy: { createdAt: 'asc' },
      take: EMAILS_PER_DAY,
      select: NOTICE_SELECT,
    });
    return this.sendNotices(users.map((user) => ({ user, notice: 365 })));
  }

  /** Gives everyone with no end date one year from now. Returns how many changed. */
  async startYearlyForExisting(now = new Date()): Promise<number> {
    const until = oneYearAfter(now);
    return this.prisma.$transaction(async (tx) => {
      const users = await tx.user.findMany({ where: { plan: 'PREMIUM', premiumUntil: null }, select: { id: true } });
      const ids = users.map((u) => u.id);
      const { count } = await tx.user.updateMany({
        where: { id: { in: ids }, plan: 'PREMIUM', premiumUntil: null },
        data: { premiumUntil: until, premiumNotice: CHANGE_DUE },
      });
      // So revoking one of these codes works like any other.
      await tx.accessToken.updateMany({
        where: { usedById: { in: ids }, revokedAt: null, premiumTo: null },
        data: { premiumFrom: now, premiumTo: until },
      });
      return count;
    });
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private async findCode(tx: Tx, tokenId: string) {
    const token = await tx.accessToken.findUnique({ where: { id: tokenId } });
    if (!token) throw new NotFoundException('Token not found');
    return token;
  }

  /**
   * A code and its student's Premium, with the student's row held. The code is
   * read again once we hold it: another revoke may have moved its dates while we waited.
   */
  private async lockCode(tx: Tx, tokenId: string, now: Date) {
    const before = await this.findCode(tx, tokenId);
    if (!before.usedById) return { token: before, state: null };
    const state = await this.lock(tx, before.usedById, now);
    return { token: await this.findCode(tx, tokenId), state };
  }

  private startOfNewTime(state: PremiumState, now: Date): Date {
    if (state.active && !state.until) {
      throw new ConflictException('This account already has Premium with no end date.');
    }
    return state.active ? state.until! : now;
  }

  private async giveTime(tx: Tx, userId: string, tokenId: string, from: Date, until: Date) {
    await tx.accessToken.update({ where: { id: tokenId }, data: { premiumFrom: from, premiumTo: until } });
    await tx.user.update({ where: { id: userId }, data: { plan: 'PREMIUM', premiumUntil: until, premiumNotice: null } });
  }

  private async moveLaterCodes(tx: Tx, userId: string, after: Date, byMs: number) {
    const later = await tx.accessToken.findMany({
      where: { usedById: userId, revokedAt: null, premiumFrom: { gte: after } },
      select: { id: true, premiumFrom: true, premiumTo: true },
    });
    for (const t of later) {
      await tx.accessToken.update({
        where: { id: t.id },
        data: {
          premiumFrom: new Date(t.premiumFrom!.getTime() - byMs),
          premiumTo: new Date(t.premiumTo!.getTime() - byMs),
        },
      });
    }
  }

  private async sendNotices(list: { user: NoticeUser; notice: PremiumNotice }[]): Promise<number> {
    if (list.length === 0 || this.sending) return 0;
    if (!this.mail.isReady) {
      this.logger.warn(`${list.length} Premium email(s) are due, but email isn't configured`);
      return 0;
    }
    this.sending = true;
    let sent = 0;
    try {
      const { priceNaira } = await this.settings.getPaymentDetails();
      for (const { user, notice } of list) {
        // Claim it first, so a crash can't email anyone twice. Only if nothing
        // changed since the list was made: they may have renewed meanwhile.
        const { count } = await this.prisma.user.updateMany({
          where: { id: user.id, premiumUntil: user.premiumUntil, premiumNotice: user.premiumNotice },
          data: { premiumNotice: notice },
        });
        if (count === 0) continue;
        try {
          await this.mail.sendPremiumNotice(
            user.deliveryEmail || user.email, user.name, notice, premiumDate(user.premiumUntil!), priceNaira,
          );
          sent++;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.warn(`Premium email failed for user ${user.id}: ${message}`);
          const outOfQuota = /quota|rate limit|429/i.test(message);
          // It never went out, so it can go next time. After a timeout it might
          // have, so that one stays claimed rather than risk a second copy.
          if (outOfQuota || neverReachedGmail(err)) {
            await this.prisma.user.updateMany({
              where: { id: user.id, premiumUntil: user.premiumUntil, premiumNotice: notice },
              data: { premiumNotice: user.premiumNotice },
            });
          }
          if (outOfQuota) break; // every further send would fail too
        }
        await sleep(SEND_GAP_MS);
      }
    } finally {
      this.sending = false;
    }
    this.logger.log(`Premium emails: ${sent} of ${list.length} sent`);
    return sent;
  }
}

/** No connection was made, or Gmail answered with a refusal. */
function neverReachedGmail(err: unknown): boolean {
  const { code, status } = (err ?? {}) as { code?: unknown; status?: unknown };
  if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'].includes(String(code))) return true;
  const http = Number(status ?? code);
  return http === 401 || http === 403 || http === 503;
}

const NOTICE_SELECT = {
  id: true, name: true, email: true, deliveryEmail: true, premiumUntil: true, premiumNotice: true,
} as const;

type NoticeUser = Prisma.UserGetPayload<{ select: typeof NOTICE_SELECT }>;
