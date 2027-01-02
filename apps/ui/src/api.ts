/** Talks to the main PC. */
export class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
export const OFFLINE = 'offline';

// A PC keeps its id, so a student who reloads stays in the same seat.
// crypto.randomUUID isn't available over the school network's plain http.
function pcId(): string {
  let id = localStorage.getItem('pc');
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('pc', id);
  }
  return id;
}

export async function api<T = unknown>(method: 'GET' | 'POST', path: string, o: { token?: string; body?: unknown; timeout?: number } = {}): Promise<T> {
  return send<T>(path, o.timeout ?? 10_000, {
    method,
    headers: { 'content-type': 'application/json', 'x-pc-id': pcId(), ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) },
    body: method === 'POST' ? JSON.stringify(o.body ?? {}) : undefined,
  });
}

/** A backup file, sent as it is. */
export function upload<T>(path: string, file: File, o: { token?: string; licenceKey: string }): Promise<T> {
  // A header holds plain characters only. No licence key has any others.
  const key = o.licenceKey.replace(/[^\x20-\x7e]/g, '');
  return send<T>(path, 300_000, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', 'x-licence-key': key, ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) },
    body: file,
  });
}

async function send<T>(path: string, timeout: number, how: RequestInit): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const res = await fetch(`/api${path}`, { ...how, signal: stop.signal });
    const data = await res.json();
    if (!res.ok) throw new ApiError(data.code, data.message);
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(OFFLINE, location.pathname === '/own' ? 'Acadmate has stopped. Close it and open it again. Your answers are safe.' : 'This computer can’t reach the main computer.');
  } finally {
    clearTimeout(timer);
  }
}

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');
export const codeOf = (err: unknown) => (err instanceof ApiError ? err.code : '');
