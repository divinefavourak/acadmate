/**
 * The signed licence file a school's main PC keeps. The app checks it offline
 * with the public key, so nothing here may depend on the database.
 * Format: ACL1.<payload as base64url JSON>.<Ed25519 signature as base64url>
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, KeyObject, randomInt, sign, verify } from 'crypto';

const PREFIX = 'ACL1';
/** After a licence ends the school can still start exams for this long. */
export const GRACE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface LicencePayload {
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

export type LicenceStatus = 'active' | 'grace' | 'ended' | 'not-started' | 'wrong-pc';

export function signLicence(payload: LicencePayload, privateKey: KeyObject): string {
  const body = `${PREFIX}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return `${body}.${sign(null, Buffer.from(body), privateKey).toString('base64url')}`;
}

/** The contents if we signed it and nothing was changed, else null. */
export function readLicence(file: string, publicKey: KeyObject): LicencePayload | null {
  const parts = file.trim().split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  try {
    const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
    if (!verify(null, signed, publicKey, Buffer.from(parts[2], 'base64url'))) return null;
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as LicencePayload;
  } catch {
    return null;
  }
}

export function licenceStatus(
  licence: Pick<LicencePayload, 'machineId' | 'startsAt' | 'endsAt' | 'graceDays'>,
  machineId: string,
  now: Date,
): LicenceStatus {
  if (licence.machineId !== machineId) return 'wrong-pc';
  const end = new Date(licence.endsAt).getTime();
  if (now.getTime() < new Date(licence.startsAt).getTime()) return 'not-started';
  if (now.getTime() < end) return 'active';
  return now.getTime() < end + licence.graceDays * DAY_MS ? 'grace' : 'ended';
}

// ─── Keys ────────────────────────────────────────────────────────────────────

/** From LICENCE_PRIVATE_KEY (base64 PKCS8). Throws if it isn't an Ed25519 key. */
export function loadPrivateKey(base64: string): KeyObject {
  const key = createPrivateKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('LICENCE_PRIVATE_KEY is not an Ed25519 key');
  return key;
}

export const publicKeyOf = (privateKey: KeyObject): KeyObject => createPublicKey(privateKey);

export function newKeyPair(): { privateKey: string; publicKey: string } {
  const pair = generateKeyPairSync('ed25519');
  return {
    privateKey: pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    publicKey: pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  };
}

// No 0/O or 1/I/L, so a key read over the phone still works.
const KEY_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** ACMS-XXXX-XXXX-XXXX-XXXX, from a secure random source: the key is all a PC needs to activate. */
export function newLicenceKey(): string {
  const group = () => Array.from({ length: 4 }, () => KEY_CHARS[randomInt(KEY_CHARS.length)]).join('');
  return ['ACMS', group(), group(), group(), group()].join('-');
}

/** Accepts a key typed with spaces, lower case or missing dashes. */
export function tidyLicenceKey(typed: string): string {
  return (typed.toUpperCase().replace(/[^A-Z0-9]/g, '').match(/.{1,4}/g) ?? []).join('-');
}
