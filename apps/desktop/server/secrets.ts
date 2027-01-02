import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

// Async, so a whole class signing in at once doesn't freeze the exam.
const derive = (text: string, salt: Buffer, cost: number) =>
  new Promise<Buffer>((done, fail) => scrypt(text, salt, 32, { N: cost }, (err, key) => (err ? fail(err) : done(key))));

const PASSWORD_COST = 16384;
/**
 * Anyone holding the database could try all million PINs at either cost, so what
 * protects a PIN is the limit on wrong tries. This is 4 times quicker, which matters
 * when a room signs in together or a whole school is imported.
 */
export const PIN_COST = 4096;

/** `salt.key`, then the cost when it isn't the usual one. */
export async function hashSecret(text: string, cost = PASSWORD_COST): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(text, salt, cost)).toString('base64')}${cost === PASSWORD_COST ? '' : `.${cost}`}`;
}

export async function checkSecret(text: string, stored: string): Promise<boolean> {
  const [salt, key, cost] = stored.split('.');
  return timingSafeEqual(await derive(text, Buffer.from(salt, 'base64'), Number(cost ?? PASSWORD_COST)), Buffer.from(key, 'base64'));
}

export const newPin = (): string => String(randomInt(1_000_000)).padStart(6, '0');

/** Slows down guessing: after 5 wrong tries a name waits a minute. Only for real accounts, which keeps it small. */
export class Attempts {
  private readonly wrong = new Map<string, { count: number; until: number }>();

  blocked(name: string, now: number): boolean {
    const entry = this.wrong.get(name);
    if (entry && now >= entry.until) this.wrong.delete(name);
    return (this.wrong.get(name)?.count ?? 0) >= 5;
  }

  /** Counted before the slow check, so tries sent together all count. */
  add(name: string, now: number): void {
    this.wrong.set(name, { count: (this.wrong.get(name)?.count ?? 0) + 1, until: now + 60_000 });
  }

  clear(name: string): void {
    this.wrong.delete(name);
  }
}
