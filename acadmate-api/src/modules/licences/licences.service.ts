import {
  ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { KeyObject } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { oneYearAfter } from '../premium/premium-time';
import {
  GRACE_DAYS, licenceStatus, loadPrivateKey, newLicenceKey, publicKeyOf, readLicence, signLicence, tidyLicenceKey,
} from './licence-file';

type Tx = Prisma.TransactionClient;

export interface LicenceDetails {
  school: string;
  computers: number;
  contactName?: string;
  contactPhone?: string;
  note?: string;
}

export interface MainPc {
  machineId: string;
  machineName?: string;
  appVersion?: string;
}

const LICENCE_SELECT = {
  id: true, key: true, school: true, contactName: true, contactPhone: true, computers: true,
  startsAt: true, endsAt: true, revokedAt: true, note: true, createdAt: true,
  activations: {
    where: { releasedAt: null },
    select: { id: true, machineName: true, appVersion: true, activatedAt: true, lastSeenAt: true },
  },
} as const;

@Injectable()
export class LicencesService {
  private readonly logger = new Logger(LicencesService.name);
  private readonly privateKey: KeyObject | null;

  constructor(private readonly prisma: PrismaService) {
    this.privateKey = this.readKey();
  }

  get isReady(): boolean {
    return this.privateKey !== null;
  }

  // ─── Admin ─────────────────────────────────────────────────────────────────

  async list() {
    const licences = await this.prisma.schoolLicence.findMany({ orderBy: { createdAt: 'desc' }, select: LICENCE_SELECT });
    return { ready: this.isReady, licences };
  }

  /** A new licence for one year from now. */
  async issue(adminId: string, details: LicenceDetails, now = new Date()) {
    return this.prisma.schoolLicence.create({
      data: { ...details, key: newLicenceKey(), startsAt: now, endsAt: oneYearAfter(now), issuedById: adminId },
      select: LICENCE_SELECT,
    });
  }

  async update(id: string, details: Partial<LicenceDetails>) {
    await this.find(id);
    return this.prisma.schoolLicence.update({ where: { id }, data: details, select: LICENCE_SELECT });
  }

  /**
   * Adds a year: after the current end if that's still ahead, else from now.
   * `seenEndsAt` is the end date on the admin's screen, so a repeated click
   * (or a second admin) can't add two years.
   */
  async renew(id: string, seenEndsAt: Date, now = new Date()) {
    const licence = await this.find(id);
    if (licence.revokedAt) throw new ConflictException('This licence is revoked. Restore it before renewing.');
    const ended = licence.endsAt <= now;
    const { count } = await this.prisma.schoolLicence.updateMany({
      where: { id, endsAt: seenEndsAt, revokedAt: null },
      data: { endsAt: oneYearAfter(ended ? now : licence.endsAt) },
    });
    if (count === 0) throw new ConflictException('This licence has just been changed. Refresh to see its new end date.');
    return this.show(id);
  }

  async setRevoked(id: string, revoked: boolean) {
    await this.find(id);
    return this.prisma.schoolLicence.update({
      where: { id },
      data: { revokedAt: revoked ? new Date() : null },
      select: LICENCE_SELECT,
    });
  }

  /** Frees the licence from its main PC, so the school can activate another one. */
  async release(id: string) {
    await this.find(id);
    await this.prisma.licenceActivation.updateMany({ where: { licenceId: id, releasedAt: null }, data: { releasedAt: new Date() } });
    return this.show(id);
  }

  // ─── The app ───────────────────────────────────────────────────────────────

  /**
   * Gives a main PC its signed licence. The app also calls this again later to
   * pick up a renewal or a new computer limit. An ended licence still
   * activates: a school restoring a backup on a new PC must reach its results.
   */
  async activate(typedKey: string, pc: MainPc, now = new Date()) {
    const privateKey = this.requireKey();
    const found = await this.prisma.schoolLicence.findUnique({ where: { key: tidyLicenceKey(typedKey) }, select: { id: true } });
    if (!found) throw new NotFoundException('That licence key isn’t right. Check it and try again.');

    return this.prisma.$transaction(async (tx) => {
      // Two PCs activating at once: the second waits here, then sees the first.
      await tx.$queryRaw`SELECT id FROM school_licences WHERE id = ${found.id} FOR UPDATE`;
      const licence = await tx.schoolLicence.findUniqueOrThrow({ where: { id: found.id } });
      if (licence.revokedAt) {
        throw new ForbiddenException({ error: 'LICENCE_REVOKED', message: 'This licence has been cancelled. Please contact Acadmate.' });
      }
      const activationId = await this.claimPc(tx, licence.id, pc, now);
      const payload = {
        licenceId: licence.id,
        activationId,
        school: licence.school,
        computers: licence.computers,
        machineId: pc.machineId,
        startsAt: licence.startsAt.toISOString(),
        endsAt: licence.endsAt.toISOString(),
        graceDays: GRACE_DAYS,
        issuedAt: now.toISOString(),
      };
      return { licence: signLicence(payload, privateKey), details: payload };
    });
  }

  /** Lets a main PC download question packs. Checks the live licence, not just the file it sends. */
  async checkAccess(file: string | undefined, now = new Date()): Promise<void> {
    const payload = file ? readLicence(file, publicKeyOf(this.requireKey())) : null;
    if (!payload) throw new UnauthorizedException('A valid school licence is needed.');
    const activation = await this.prisma.licenceActivation.findUnique({
      where: { id: payload.activationId },
      include: { licence: true },
    });
    if (!activation || activation.releasedAt) {
      throw new ForbiddenException({ error: 'LICENCE_MOVED', message: 'This licence is now on another PC.' });
    }
    const { licence } = activation;
    if (licence.revokedAt) {
      throw new ForbiddenException({ error: 'LICENCE_REVOKED', message: 'This licence has been cancelled. Please contact Acadmate.' });
    }
    const status = licenceStatus(
      { machineId: activation.machineId, startsAt: licence.startsAt.toISOString(), endsAt: licence.endsAt.toISOString(), graceDays: GRACE_DAYS },
      payload.machineId,
      now,
    );
    if (status !== 'active' && status !== 'grace') {
      throw new ForbiddenException({ error: 'LICENCE_ENDED', message: 'This licence has ended. Renew it to download questions.' });
    }
    await this.prisma.licenceActivation.update({ where: { id: activation.id }, data: { lastSeenAt: now } });
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private async claimPc(tx: Tx, licenceId: string, pc: MainPc, now: Date): Promise<string> {
    const current = await tx.licenceActivation.findFirst({ where: { licenceId, releasedAt: null } });
    if (current && current.machineId !== pc.machineId) {
      throw new ConflictException({
        error: 'LICENCE_IN_USE',
        message: `This licence is already on another PC${current.machineName ? ` (${current.machineName})` : ''}. Ask Acadmate to move it.`,
      });
    }
    const seen = { machineName: pc.machineName, appVersion: pc.appVersion, lastSeenAt: now };
    const row = current
      ? await tx.licenceActivation.update({ where: { id: current.id }, data: seen })
      : await tx.licenceActivation.create({ data: { licenceId, machineId: pc.machineId, ...seen, activatedAt: now } });
    return row.id;
  }

  private async find(id: string) {
    const licence = await this.prisma.schoolLicence.findUnique({ where: { id } });
    if (!licence) throw new NotFoundException('Licence not found');
    return licence;
  }

  private show(id: string) {
    return this.prisma.schoolLicence.findUniqueOrThrow({ where: { id }, select: LICENCE_SELECT });
  }

  private requireKey(): KeyObject {
    if (!this.privateKey) throw new ServiceUnavailableException('School licences aren’t set up on the server yet.');
    return this.privateKey;
  }

  private readKey(): KeyObject | null {
    const value = process.env.LICENCE_PRIVATE_KEY;
    if (!value) return null;
    try {
      return loadPrivateKey(value);
    } catch {
      // Never log the value or the parser's message: it's the signing key.
      this.logger.error('LICENCE_PRIVATE_KEY can’t be read, so school licences are off');
      return null;
    }
  }
}
