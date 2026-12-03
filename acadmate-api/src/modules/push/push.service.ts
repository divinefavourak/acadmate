import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as webpush from 'web-push';
import { WebPushError } from 'web-push';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { DailyService } from '../daily/daily.service';
import { lagosDay, lagosDayStart, previousDay } from '../../common/utils/lagos-day.util';
import { isAllowedPushEndpoint } from './push-endpoint';

/** What the service worker (public/sw.js) shows. `url` is a same-site path. */
export interface PushPayload {
  title: string;
  body: string;
  url: string;
  /** Same tag replaces an earlier notification instead of stacking. */
  tag?: string;
}

export interface PushRunResult {
  devices: number;
  sent: number;
  failed: number;
  removed: number;
}

type Target = { id: string; endpoint: string; p256dh: string; auth: string };

/** How long a push service may hold a message: seconds, or until a fixed moment. */
type Expiry = number | Date;

const DAY_S = 24 * 60 * 60;
const CONCURRENCY = 10; // parallel requests to the push services
const STREAK_MIN_DAYS = 2; // a 1-day "streak" isn't worth a nudge

/**
 * Web Push (VAPID) to students who turned it on. No third-party service:
 * web-push signs each message with our key pair and hands it to the browser
 * vendor's push service (Google, Mozilla, Apple, Microsoft).
 *
 * Without VAPID keys in the env, the service stays off and says so at boot,
 * like MailService does for Gmail.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  private ready = false;
  private key: string | null = null;
  private streakRunning = false;
  private broadcastRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly daily: DailyService,
  ) {}

  onModuleInit() {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    const subject = process.env.VAPID_SUBJECT?.trim();
    const missing = [
      !publicKey && 'VAPID_PUBLIC_KEY',
      !privateKey && 'VAPID_PRIVATE_KEY',
      !subject && 'VAPID_SUBJECT',
    ].filter(Boolean);
    if (missing.length) {
      this.logger.warn(`Web Push not configured, push notifications are off. Missing: ${missing.join(', ')}`);
      return;
    }
    try {
      webpush.setVapidDetails(subject!, publicKey!, privateKey!);
      this.key = publicKey!;
      this.ready = true;
      this.logger.log('Web Push configured');
    } catch (err) {
      this.logger.error(`Web Push keys rejected: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  get isReady(): boolean {
    return this.ready;
  }

  /** The VAPID public key browsers subscribe with, or null when push is off. */
  get publicKey(): string | null {
    return this.key;
  }

  // ── Subscriptions ─────────────────────────────────────────────────────────

  /**
   * Saves this browser for this student. A browser has one endpoint, so if
   * another account subscribed it earlier, the row moves to this one.
   */
  async subscribe(userId: string, sub: { endpoint: string; p256dh: string; auth: string }, userAgent?: string) {
    // The server POSTs to this URL later, so only real push services are allowed.
    if (!isAllowedPushEndpoint(sub.endpoint)) throw new BadRequestException('Unsupported push service.');
    const data = { userId, p256dh: sub.p256dh, auth: sub.auth, userAgent: userAgent?.slice(0, 300) ?? null };
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      create: { endpoint: sub.endpoint, ...data },
      update: data,
    });
    return { subscribed: true };
  }

  /** Forgets this browser. Scoped to the student, so nobody can drop someone else's. */
  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
    return { subscribed: false };
  }

  async counts() {
    const [devices, students] = await Promise.all([
      this.prisma.pushSubscription.count(),
      this.prisma.pushSubscription.groupBy({ by: ['userId'] }).then((rows) => rows.length),
    ]);
    return { devices, students };
  }

  deviceCount(userId: string) {
    return this.prisma.pushSubscription.count({ where: { userId } });
  }

  // ── Sending ───────────────────────────────────────────────────────────────

  /** Every browser this student turned push on in. Doesn't check the master switch (callers do). */
  async sendToUser(userId: string, payload: PushPayload, expiry: Expiry = DAY_S): Promise<PushRunResult> {
    const targets = await this.prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    return this.sendAll(targets, payload, expiry);
  }

  /** "You have Premium now", after an admin grant. Never throws: the grant matters more. */
  async notifyPremiumGranted(userId: string): Promise<void> {
    try {
      if (!this.ready || !(await this.settings.getPushSettings()).enabled) return;
      await this.sendToUser(
        userId,
        {
          title: 'You have Premium now',
          body: 'Mock exams, the full weak-topic report and your streak freeze are unlocked. Thanks for supporting Acadmate.',
          url: '/dashboard',
          tag: 'premium',
        },
        7 * DAY_S,
      );
    } catch (err) {
      this.logger.warn(`Premium push failed for user ${userId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * One message to every subscribed browser. Runs in the background, since a
   * few thousand sends outlast an HTTP request; returns how many it will try.
   */
  async startBroadcast(payload: PushPayload): Promise<{ started: boolean; devices: number; reason?: string }> {
    if (!this.ready) return { started: false, devices: 0, reason: 'Web Push keys are not set on the server.' };
    if (!(await this.settings.getPushSettings()).enabled) {
      return { started: false, devices: 0, reason: 'Push notifications are switched off.' };
    }
    if (this.broadcastRunning) return { started: false, devices: 0, reason: 'A broadcast is already sending.' };

    // Taken before the first await, so a double click can't start two.
    this.broadcastRunning = true;
    let targets: Target[];
    try {
      targets = await this.prisma.pushSubscription.findMany({
        select: { id: true, endpoint: true, p256dh: true, auth: true },
      });
    } catch (err) {
      this.broadcastRunning = false;
      throw err;
    }
    void this.sendAll(targets, { ...payload, tag: payload.tag ?? 'broadcast' }, DAY_S)
      .then((r) => this.logger.log(`Push broadcast: ${JSON.stringify(r)}`))
      .catch((err) => this.logger.error('Push broadcast failed', err instanceof Error ? err.stack : String(err)))
      .finally(() => {
        this.broadcastRunning = false;
      });
    return { started: true, devices: targets.length };
  }

  /**
   * The 19:00 streak saver. Picks subscribed students who were active
   * yesterday or the day before and not yet today, then checks each one's
   * real streak with the same code the dashboard uses.
   */
  async sendStreakReminders(): Promise<PushRunResult & { students: number }> {
    const result = { students: 0, devices: 0, sent: 0, failed: 0, removed: 0 };
    const { enabled, streakReminders } = await this.settings.getPushSettings();
    if (!this.ready || !enabled || !streakReminders || this.streakRunning) return result;

    this.streakRunning = true;
    try {
      const today = lagosDay();
      const yesterday = previousDay(today);
      // Expire at Lagos midnight: a "your streak ends tonight" that arrives
      // tomorrow (phone off all evening) would be wrong. sendAll works out each
      // message's TTL from this when it sends, so a long run can't overshoot it.
      const midnight = new Date(lagosDayStart(today).getTime() + DAY_S * 1000);

      const candidates = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT p."userId" AS id
        FROM push_subscriptions p
        JOIN users u ON u.id = p."userId"
        WHERE u.role::text = 'STUDENT'
          AND EXISTS (
            SELECT 1 FROM results r
            WHERE r."userId" = p."userId" AND r."createdAt" > now() - interval '4 days'
              AND to_char((r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD')
                  IN (${yesterday}, ${previousDay(yesterday)})
          )
          AND NOT EXISTS (
            SELECT 1 FROM results r
            WHERE r."userId" = p."userId" AND r."createdAt" > now() - interval '2 days'
              AND to_char((r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD') = ${today}
          )`;

      for (const { id } of candidates) {
        if (Date.now() >= midnight.getTime()) break;
        const streak = await this.daily.streak(id);
        if (streak.activeToday || streak.current < STREAK_MIN_DAYS) continue;
        // A Premium freeze would cover today only if this week's is unused and
        // yesterday was a real practice day (see computeStreak).
        const freezeCovers = streak.freezes && !streak.freezeUsedThisWeek && !streak.frozenDays.includes(yesterday);
        const days = `${streak.current}-day streak`;
        const payload: PushPayload = freezeCovers
          ? {
              title: `Keep your ${days} going`,
              body: 'Your freeze would cover today, but you only get one a week. Five questions keeps it for a day you really need it.',
              url: '/dashboard',
              tag: 'streak',
            }
          : {
              title: `Your ${days} ends at midnight`,
              body: "Today's 5-question challenge is enough to keep it going.",
              url: '/dashboard',
              tag: 'streak',
            };
        const r = await this.sendToUser(id, payload, midnight);
        result.students++;
        result.devices += r.devices;
        result.sent += r.sent;
        result.failed += r.failed;
        result.removed += r.removed;
      }
      this.logger.log(`Streak pushes: ${JSON.stringify(result)}`);
      return result;
    } finally {
      this.streakRunning = false;
    }
  }

  /**
   * Sends to each browser, a few at a time. A 404 or 410 means the browser
   * dropped the subscription (site data cleared, permission revoked), so the
   * row is deleted; anything else is logged and the row kept.
   */
  private async sendAll(targets: Target[], payload: PushPayload, expiry: Expiry): Promise<PushRunResult> {
    const result: PushRunResult = { devices: targets.length, sent: 0, failed: 0, removed: 0 };
    if (!this.ready || targets.length === 0) return result;
    const body = JSON.stringify(payload);
    const sentIds: string[] = [];
    const goneIds: string[] = [];

    let next = 0;
    const worker = async () => {
      while (next < targets.length) {
        const TTL = typeof expiry === 'number' ? expiry : Math.floor((expiry.getTime() - Date.now()) / 1000);
        if (TTL <= 0) return; // past its deadline: the rest would be too
        const t = targets[next++];
        try {
          await webpush.sendNotification(
            { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
            body,
            { TTL, urgency: 'normal', timeout: 10_000 },
          );
          result.sent++;
          sentIds.push(t.id);
        } catch (err) {
          const status = err instanceof WebPushError ? err.statusCode : 0;
          if (status === 404 || status === 410) {
            result.removed++;
            goneIds.push(t.id);
          } else {
            result.failed++;
            this.logger.warn(`Push to ${new URL(t.endpoint).host} failed (${status || 'network'}): ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));

    await Promise.all([
      goneIds.length && this.prisma.pushSubscription.deleteMany({ where: { id: { in: goneIds } } }),
      sentIds.length && this.prisma.pushSubscription.updateMany({ where: { id: { in: sentIds } }, data: { lastSentAt: new Date() } }),
    ]);
    return result;
  }
}
