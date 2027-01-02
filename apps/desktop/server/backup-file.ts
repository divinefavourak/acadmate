/**
 * A backup file: one line that says what it is, a line of JSON about it, then the
 * school's database, gzipped and encrypted with AES-256-GCM. The key comes from the
 * licence key, which the school has and Acadmate can look up, so it can't be lost.
 */
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open } from 'node:fs/promises';
import type { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { EngineError } from '../../core/src/index.ts';

const FIRST_LINE = 'ACADMATE-BACKUP-1\n';
const TAG = 16;
const BIGGEST_HEADER = 4096;

export interface BackupInfo {
  school: string;
  madeAt: string;
  students: number;
  exams: number;
}

interface Header extends BackupInfo {
  salt: string;
  iv: string;
}

const damaged = () => new EngineError('bad-backup', 'This is not an Acadmate backup, or it is damaged. Choose another one.');

/** As the API tidies it, so spaces, lower case and missing dashes don't matter. */
const tidyKey = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
const keyFrom = (licenceKey: string, salt: Buffer) =>
  new Promise<Buffer>((done, fail) => scrypt(tidyKey(licenceKey), salt, 32, (err, key) => (err ? fail(err) : done(key))));

/** Writes the file and makes sure it has really reached the drive. */
export async function writeBackup(database: string, to: string, licenceKey: string, info: BackupInfo): Promise<void> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header: Header = { ...info, salt: salt.toString('base64'), iv: iv.toString('base64') };
  const start = Buffer.from(`${FIRST_LINE}${JSON.stringify(header)}\n`);
  const cipher = createCipheriv('aes-256-gcm', await keyFrom(licenceKey, salt), iv).setAAD(start);
  const file = await open(to, 'wx');
  try {
    await file.writeFile(start);
    await pipeline(createReadStream(database), createGzip(), cipher, async (parts: AsyncIterable<Buffer>) => {
      for await (const part of parts) await file.appendFile(part);
    });
    await file.appendFile(cipher.getAuthTag());
    await file.sync();
  } finally {
    await file.close();
  }
}

export async function readInfo(from: string): Promise<BackupInfo> {
  const { school, madeAt, students, exams } = (await readStart(from)).header;
  return { school, madeAt, students, exams };
}

/** Decrypts into `to`. Reads it all before trusting any of it, so use the result only if this doesn't throw. */
export async function openBackup(from: string, to: Writable | string, licenceKey: string): Promise<BackupInfo> {
  const { header, start, size } = await readStart(from);
  const file = await open(from);
  const tag = Buffer.alloc(TAG);
  try {
    await file.read(tag, 0, TAG, size - TAG);
  } finally {
    await file.close();
  }
  const key = await keyFrom(licenceKey, Buffer.from(header.salt, 'base64'));
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(header.iv, 'base64')).setAAD(start).setAuthTag(tag);
    await pipeline(createReadStream(from, { start: start.length, end: size - TAG - 1 }), decipher, createGunzip(), typeof to === 'string' ? createWriteStream(to, { flags: 'wx' }) : to);
  } catch (err) {
    // A full disk is its own problem. Anything else means the key or the file is wrong, and they look the same.
    if (['ENOSPC', 'EACCES', 'EEXIST'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err;
    throw new EngineError('wrong-key', `That licence key doesn't open this backup, or the file is damaged. It needs the key of ${header.school}.`);
  }
  return header;
}

async function readStart(from: string): Promise<{ header: Header; start: Buffer; size: number }> {
  const file = await open(from).catch(() => { throw damaged(); });
  try {
    const { size } = await file.stat();
    const { buffer, bytesRead } = await file.read(Buffer.alloc(FIRST_LINE.length + BIGGEST_HEADER), 0, FIRST_LINE.length + BIGGEST_HEADER, 0);
    const end = buffer.indexOf('\n', FIRST_LINE.length);
    if (buffer.toString('latin1', 0, FIRST_LINE.length) !== FIRST_LINE || end < 0 || end >= bytesRead || size <= end + 1 + TAG) throw damaged();
    const start = buffer.subarray(0, end + 1);
    const header = JSON.parse(start.toString('utf8', FIRST_LINE.length)) as Header;
    if (typeof header.school !== 'string' || typeof header.salt !== 'string' || typeof header.iv !== 'string') throw damaged();
    return { header, start, size };
  } catch {
    throw damaged();
  } finally {
    await file.close();
  }
}
