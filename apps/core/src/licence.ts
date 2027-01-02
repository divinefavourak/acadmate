/**
 * Checks the signed files the API issues (acadmate-api/src/modules/licences/licence-file.ts)
 * without internet, using only the public key built into the app.
 */
import { fromBase64 } from './bytes.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Licence {
  licenceId: string;
  activationId: string;
  school: string;
  computers: number;
  machineId: string;
  startsAt: string;
  endsAt: string;
  graceDays: number;
  issuedAt: string;
}

/** A linked student app. It must go online again by `validUntil`. */
export interface Pass {
  deviceId: string;
  userId: string;
  name: string | null;
  plan: 'FREE' | 'PREMIUM';
  premiumUntil: string | null;
  issuedAt: string;
  validUntil: string;
}

/** A version of the Windows app (apps/desktop/release.mjs signs it, with its own key). */
export interface Release {
  /** Such as 1.4.0 */
  version: string;
  url: string;
  size: number;
  sha256: string;
  /** What is new, in a sentence or two for the school. */
  notes: string;
}

export type LicenceStatus = 'active' | 'grace' | 'ended' | 'not-started' | 'wrong-pc';

/** The contents if we signed it and nothing was changed, else null. `publicKey` is base64 SPKI. */
export const readLicence = (file: string, publicKey: string) => read<Licence>('ACL1', file, publicKey);
export const readPass = (file: string, publicKey: string) => read<Pass>('ACP1', file, publicKey);

export const readRelease = (file: string, publicKey: string) => read<Release>('ACR1', file, publicKey);

/** Whether `a` came after `b`. Both are like 1.4.0. */
export function newerVersion(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  const at = x.findIndex((n, i) => n !== y[i]);
  return at >= 0 && x[at] > y[at];
}

async function read<T>(prefix: string, file: string, publicKey: string): Promise<T | null> {
  const parts = file.trim().split('.');
  if (parts.length !== 3 || parts[0] !== prefix) return null;
  const key = await crypto.subtle.importKey('spki', fromBase64(publicKey), { name: 'Ed25519' }, false, ['verify']);
  try {
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    if (!(await crypto.subtle.verify({ name: 'Ed25519' }, key, fromBase64(parts[2]), signed))) return null;
    return JSON.parse(new TextDecoder().decode(fromBase64(parts[1]))) as T;
  } catch {
    return null;
  }
}

/**
 * Setting the PC's clock back must not stretch a licence, so the app stores the
 * latest time it has seen and uses whichever is later. Going online replaces the
 * stored time with the server's, which also repairs a clock once set too far ahead.
 */
export const latestTime = (now: number, lastSeen: number | null): number => Math.max(now, lastSeen ?? 0);

export function licenceStatus(licence: Pick<Licence, 'machineId' | 'startsAt' | 'endsAt' | 'graceDays'>, machineId: string, now: number): LicenceStatus {
  if (licence.machineId !== machineId) return 'wrong-pc';
  const end = Date.parse(licence.endsAt);
  if (now < Date.parse(licence.startsAt)) return 'not-started';
  if (now < end) return 'active';
  return now < end + licence.graceDays * DAY_MS ? 'grace' : 'ended';
}

/** New exams need a running licence. Old results can always be opened. */
export const canStartExams = (status: LicenceStatus): boolean => status === 'active' || status === 'grace';

export function passStatus(pass: Pass, now: number): 'premium' | 'free' | 'go-online' {
  if (now >= Date.parse(pass.validUntil)) return 'go-online';
  return pass.plan === 'PREMIUM' && (!pass.premiumUntil || now < Date.parse(pass.premiumUntil)) ? 'premium' : 'free';
}
