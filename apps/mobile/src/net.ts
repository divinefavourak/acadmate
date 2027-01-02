import { CapacitorHttp } from '@capacitor/core';
import { fromBase64 } from '../../core/src/bytes.ts';

/**
 * Asks the website from Android itself. The page's own fetch would need the website to
 * allow this app's address. Subjects arrive as base64, everything else as text or JSON.
 * Android answers once it has everything, and gives up after a minute with nothing new.
 */
export const phoneFetch: typeof fetch = async (input, init = {}) => {
  const url = String(input);
  const signal = init.signal;
  const request = CapacitorHttp.request({
    url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>,
    data: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    responseType: url.includes('/app/packs/') ? 'arraybuffer' : 'text', connectTimeout: 30_000, readTimeout: 60_000,
  });
  let stop = () => {};
  const stopped = new Promise<never>((_, no) => { stop = () => no(new Error('stopped')); });
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop);
  try {
    const { status, data, headers } = await Promise.race([request, stopped]);
    return new Response(bodyOf(status, data, url), { status, headers: { 'content-type': headers['Content-Type'] ?? headers['content-type'] ?? '' } });
  } finally {
    signal?.removeEventListener('abort', stop);
  }
};

/** Android reads JSON for us, whatever we ask for, and sends errors as text. */
export function bodyOf(status: number, data: unknown, url: string): BodyInit {
  if (typeof data !== 'string') return JSON.stringify(data ?? null);
  return status < 300 && url.includes('/app/packs/') ? fromBase64(data) : data;
}
