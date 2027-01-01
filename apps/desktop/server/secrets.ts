import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

// Async, so a whole class signing in at once doesn't freeze the exam.
const derive = (text: string, salt: Buffer) =>
  new Promise<Buffer>((done, fail) => scrypt(text, salt, 32, (err, key) => (err ? fail(err) : done(key))));

export async function hashSecret(text: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(text, salt)).toString('base64')}`;
}

export async function checkSecret(text: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split('.').map((part) => Buffer.from(part, 'base64'));
  return timingSafeEqual(await derive(text, salt), key);
}

export const newPin = (): string => String(randomInt(1_000_000)).padStart(6, '0');

/** Slows down guessing: after 5 wrong tries a name waits a minute. */
export class Attempts {
  private readonly wrong = new Map<string, { count: number; until: number }>();

  blocked(name: string, now: number): boolean {
    const entry = this.wrong.get(name);
    if (entry && now >= entry.until) this.wrong.delete(name);
    return (this.wrong.get(name)?.count ?? 0) >= 5;
  }

  /** Counted before the slow check, so tries sent together all count. */
  add(name: string, now: number): void {
    if (this.wrong.size > 10_000) this.wrong.clear();
    this.wrong.set(name, { count: (this.wrong.get(name)?.count ?? 0) + 1, until: now + 60_000 });
  }

  clear(name: string): void {
    this.wrong.delete(name);
  }
}
