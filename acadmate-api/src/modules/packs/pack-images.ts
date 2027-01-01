import { UploadService } from '../upload/upload.service';

export interface PackImage {
  type: string;
  base64: string;
}

const TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

/**
 * A question's picture, to put inside the pack. Null when it can never work
 * (missing, wrong type, not one of our uploads), so that question is left out.
 * Throws when it might work later, so a bad connection can't produce a pack
 * with questions missing.
 */
export async function loadPackImage(url: string, upload: UploadService): Promise<PackImage | null> {
  if (url.startsWith('data:')) {
    try {
      const file = upload.parseDataUri(url);
      return { type: file.mimetype, base64: file.buffer.toString('base64') };
    } catch {
      return null;
    }
  }
  // Only our own uploads: the server must not fetch any address someone typed in.
  if (!url.startsWith('https://res.cloudinary.com/')) return null;
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  if (!cloud) throw new Error('CLOUDINARY_CLOUD_NAME isn’t set, so pictures can’t be downloaded');
  if (new URL(url).pathname.split('/')[1] !== cloud) return null; // someone else's account

  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if ([400, 404, 410].includes(res.status)) return null;
  if (!res.ok) throw new Error(`Picture download failed (${res.status})`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const bytes = Buffer.from(await res.arrayBuffer());
  return TYPES.includes(type) && bytes.length <= MAX_BYTES ? { type, base64: bytes.toString('base64') } : null;
}
