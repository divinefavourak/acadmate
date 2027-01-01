import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { EventsService } from '../../events/events.service';
import { PushService } from '../../push/push.service';
import { PremiumService } from '../../premium/premium.service';
import { premiumDate } from '../../premium/premium-time';

function generateCode(): string {
  // Avoids visually ambiguous chars (0/O, 1/I)
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `ACM-${seg()}-${seg()}`;
}

const TOKEN_LIST_SELECT = {
  id: true,
  code: true,
  note: true,
  createdAt: true,
  usedAt: true,
  revokedAt: true,
  usedBy: { select: { id: true, name: true, email: true, plan: true, premiumUntil: true } },
  generatedBy: { select: { id: true, name: true } },
} as const;

@Injectable()
export class AdminTokensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly push: PushService,
    private readonly premium: PremiumService,
  ) {}

  async generateToken(adminId: string, note?: string) {
    let code: string;
    let attempts = 0;
    do {
      code = generateCode();
      attempts++;
      const exists = await this.prisma.accessToken.findUnique({ where: { code } });
      if (!exists) break;
    } while (attempts < 10);

    const token = await this.prisma.accessToken.create({
      data: { code: code!, generatedById: adminId, note: note ?? null },
      select: { id: true, code: true, note: true, createdAt: true },
    });

    return { token };
  }

  /**
   * Give a student a year of Premium after checking their payment receipt. It
   * records a code already redeemed by them, so the grant shows on this page
   * and the usual Revoke button undoes it. Someone who still has Premium gets
   * another year only when `renew` is set, so a repeated click can't add two.
   */
  async grantByEmail(adminId: string, email: string, note?: string, renew = false) {
    const matches = await this.prisma.user.findMany({
      where: { email: { equals: email.trim(), mode: 'insensitive' } },
      select: { id: true, name: true, email: true },
      take: 2,
    });
    if (matches.length === 0) {
      throw new NotFoundException(`No account uses ${email.trim()}. Ask the student which email they signed up with.`);
    }
    if (matches.length > 1) {
      throw new ConflictException('More than one account matches that email. Type it exactly as the student signed up.');
    }
    const user = matches[0];
    const label = `Granted by email${note?.trim() ? `: ${note.trim()}` : ''}`;

    const { token, until, renewal } = await this.prisma.$transaction(async (tx) => {
      const current = await this.premium.lock(tx, user.id);
      if (current.active && current.until && !renew) {
        throw new ConflictException({
          statusCode: 409,
          error: 'ALREADY_PREMIUM', // the error filter passes this on to the admin page
          message: `${user.email} has Premium until ${premiumDate(current.until)}.`,
        });
      }
      const created = await tx.accessToken.create({
        data: {
          code: await this.freeCode(tx),
          note: label,
          generatedById: adminId,
          usedById: user.id,
          usedAt: new Date(),
        },
        select: { id: true },
      });
      const added = await this.premium.addYear(tx, user.id, created.id);
      // Same fields as listTokens, so the page can show this code straight away.
      const row = await tx.accessToken.findUniqueOrThrow({ where: { id: created.id }, select: TOKEN_LIST_SELECT });
      return { token: row, ...added };
    });

    this.events.record('premium_granted', user.id, { via: 'grant', renewal });
    // The student is usually away when this happens (they paid, then waited).
    void this.push.notifyPremiumGranted(user.id);
    return { granted: true, user, premiumUntil: until, token };
  }

  private async freeCode(tx: Prisma.TransactionClient): Promise<string> {
    for (let i = 0; i < 10; i++) {
      const code = generateCode();
      if (!(await tx.accessToken.findUnique({ where: { code } }))) return code;
    }
    throw new ConflictException('Could not generate a unique code. Try again.');
  }

  async listTokens(limit = 50, offset = 0) {
    const safeLimit = Math.min(limit, 100);
    const [tokens, total] = await this.prisma.$transaction([
      this.prisma.accessToken.findMany({
        take: safeLimit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        select: TOKEN_LIST_SELECT,
      }),
      this.prisma.accessToken.count(),
    ]);

    return { tokens, total, limit: safeLimit, offset };
  }

  async deleteToken(tokenId: string) {
    const token = await this.prisma.accessToken.findUnique({ where: { id: tokenId } });
    if (!token) throw new NotFoundException('Token not found');
    if (token.usedById) throw new ConflictException('Cannot delete a token that has already been redeemed');
    await this.prisma.accessToken.delete({ where: { id: tokenId } });
    return { deleted: true };
  }

  /** Takes back what's left of the time this code paid for. Other codes the student paid for still count. */
  async revokeToken(tokenId: string) {
    await this.prisma.$transaction((tx) => this.premium.revokeCode(tx, tokenId));
    return { revoked: true };
  }

  /** Gives back the time that was left when the code was revoked. */
  async reactivateToken(tokenId: string) {
    await this.prisma.$transaction((tx) => this.premium.reactivateCode(tx, tokenId));
    return { reactivated: true };
  }
}
