import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomInt } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { signPass } from '../licences/licence-file';
import { SigningKey } from '../licences/signing-key';
import { DAY_MS } from '../premium/premium-time';

export const MAX_DEVICES = 2;
const CODE_MINUTES = 10;
const OFFLINE_DAYS = 30;
// No 0/O or 1/I/L, and no vowels, so a code never spells a word.
const CODE_CHARS = 'BCDFGHJKMNPQRSTVWXZ23456789';

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
const newCode = () => Array.from({ length: 8 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
const showCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
const tidyCode = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, '');

export interface AppInfo {
  deviceName: string;
  platform: string;
  appVersion?: string;
}

interface PlanInfo {
  plan: 'FREE' | 'PREMIUM';
  premiumUntil: Date | null;
}

export function hasPremium(user: PlanInfo, now = new Date()): boolean {
  return user.plan === 'PREMIUM' && (!user.premiumUntil || user.premiumUntil > now);
}

const DEVICE_LIST = { id: true, name: true, platform: true, linkedAt: true, lastSeenAt: true } as const;

/**
 * Links a phone or PC app to a student's account. The app shows a short code,
 * the student types it on the website while signed in, and the app's own
 * secret then works as its token. Passwords never go into the app.
 */
@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signing: SigningKey,
  ) {}

  // ─── The app ───────────────────────────────────────────────────────────────

  async start(app: AppInfo, now = new Date()) {
    this.signing.require(); // don't hand out codes that can't lead to a working app
    await this.prisma.appLinkRequest.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - DAY_MS) } } });
    const secret = randomBytes(32).toString('base64url');
    const code = newCode();
    const expiresAt = new Date(now.getTime() + CODE_MINUTES * 60_000);
    await this.prisma.appLinkRequest.create({ data: { ...app, code, secretHash: hash(secret), expiresAt } });
    return { code: showCode(code), secret, expiresAt };
  }

  /** The app asks this every few seconds while it shows the code. Safe to ask again after a lost reply. */
  async poll(secret: string, now = new Date()): Promise<{ status: 'linked' | 'removed' | 'waiting' | 'expired' }> {
    const key = hash(secret);
    const device = await this.prisma.appDevice.findUnique({ where: { tokenHash: key }, select: { removedAt: true } });
    if (device) return { status: device.removedAt ? 'removed' : 'linked' };
    const request = await this.prisma.appLinkRequest.findUnique({ where: { secretHash: key }, select: { expiresAt: true } });
    return { status: request && request.expiresAt > now ? 'waiting' : 'expired' };
  }

  /** The linked device a token belongs to, with its student. */
  async find(token: string, now = new Date()) {
    const device = await this.prisma.appDevice.findUnique({
      where: { tokenHash: hash(token) },
      select: { id: true, removedAt: true, user: { select: { id: true, name: true, plan: true, premiumUntil: true } } },
    });
    if (!device || device.removedAt) {
      throw new UnauthorizedException({ error: 'DEVICE_REMOVED', message: 'This app is no longer linked. Link it again.' });
    }
    await this.prisma.appDevice.update({ where: { id: device.id }, data: { lastSeenAt: now } });
    return device;
  }

  /** A signed pass that lets the app work offline for a while. */
  async pass(token: string, now = new Date()) {
    const { id, user } = await this.find(token, now);
    const premium = hasPremium(user, now);
    const payload = {
      deviceId: id,
      userId: user.id,
      name: user.name,
      plan: premium ? ('PREMIUM' as const) : ('FREE' as const),
      premiumUntil: premium ? (user.premiumUntil?.toISOString() ?? null) : null,
      issuedAt: now.toISOString(),
      validUntil: new Date(now.getTime() + OFFLINE_DAYS * DAY_MS).toISOString(),
    };
    return { pass: signPass(payload, this.signing.require()), details: payload };
  }

  // ─── The student, on the website ───────────────────────────────────────────

  async list(userId: string) {
    const devices = await this.prisma.appDevice.findMany({
      where: { userId, removedAt: null },
      orderBy: { linkedAt: 'asc' },
      select: DEVICE_LIST,
    });
    return { devices, max: MAX_DEVICES };
  }

  /** What a code belongs to, so the student can check it's their own device before linking. */
  async preview(typed: string, now = new Date()) {
    const request = await this.prisma.appLinkRequest.findUnique({ where: { code: tidyCode(typed) } });
    if (!request || request.expiresAt <= now) {
      throw new NotFoundException('That code isn’t right or has run out. Check the code in the app, or ask it for a new one.');
    }
    return { deviceName: request.deviceName, platform: request.platform };
  }

  async link(userId: string, typed: string, now = new Date()) {
    await this.prisma.$transaction(async (tx) => {
      // One at a time per student, so two codes at once can't pass the limit.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      if ((await tx.appDevice.count({ where: { userId, removedAt: null } })) >= MAX_DEVICES) {
        throw new ConflictException({
          error: 'DEVICE_LIMIT',
          message: `You already have ${MAX_DEVICES} devices linked. Remove one to link this one.`,
        });
      }
      const request = await tx.appLinkRequest.findUnique({ where: { code: tidyCode(typed) } });
      const taken = request && request.expiresAt > now
        ? (await tx.appLinkRequest.deleteMany({ where: { id: request.id } })).count
        : 0;
      if (!request || taken === 0) {
        throw new NotFoundException('That code isn’t right or has run out. Check the code in the app, or ask it for a new one.');
      }
      await tx.appDevice.create({
        data: {
          userId, name: request.deviceName, platform: request.platform, appVersion: request.appVersion,
          tokenHash: request.secretHash, linkedAt: now, lastSeenAt: now,
        },
      });
    });
    return this.list(userId);
  }

  async remove(userId: string, id: string) {
    const { count } = await this.prisma.appDevice.updateMany({ where: { id, userId, removedAt: null }, data: { removedAt: new Date() } });
    if (count === 0) throw new NotFoundException('That device isn’t linked to your account.');
    return this.list(userId);
  }
}
