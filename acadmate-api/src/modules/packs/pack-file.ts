/**
 * The question pack file: JSON, gzipped, then AES-256-GCM.
 * Layout: 12-byte IV, 16-byte tag, ciphertext. The apps read the same format.
 * The encryption stops casual copying of the file; a licensed app holds the key.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { gunzipSync, gzipSync } from 'zlib';

/** Goes up when the contents change shape, which also makes every pack rebuild. */
export const PACK_FORMAT = 1;

export interface PackQuestion {
  id: string;
  text: string;
  image: string | null; // key into `images`
  year: number | null;
  school: string | null;
  examType: string | null;
  difficulty: string;
  topicId: string | null;
  proseTextId: string | null;
  options: { id: string; label: string; text: string; isCorrect: boolean }[];
  explanation: string | null;
}

export interface PackProse {
  id: string;
  title: string;
  author: string | null;
  year: number | null;
  summary: string | null;
  themes: string | null;
  sections: { title: string; content: string }[];
}

export interface PackContents {
  format: number;
  subject: { id: string; code: string; name: string };
  topics: { id: string; name: string }[];
  prose: PackProse[];
  questions: PackQuestion[];
  images: Record<string, { type: string; base64: string }>;
}

export const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

export function sealPack(contents: PackContents): { key: Buffer; data: Buffer } {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(contents))), cipher.final()]);
  return { key, data: Buffer.concat([iv, cipher.getAuthTag(), body]) };
}

/** Throws if the key is wrong or the file was changed. */
export function openPack(data: Uint8Array, key: Uint8Array): PackContents {
  const buf = Buffer.from(data);
  const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(buf.subarray(12, 28));
  const json = gunzipSync(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]));
  return JSON.parse(json.toString('utf8')) as PackContents;
}
