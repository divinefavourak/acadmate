/** A student's own PC: the practice engine, its database, and the door the screens use. */
import { timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { join } from 'node:path';
import { EngineError, Personal, type Attempt, type AttemptSummary, type PersonalOptions, type PersonalStore, type SavedPack } from '../../core/src/index.ts';
import { openDb } from './db.ts';
import { screens } from './screens.ts';
import { Updates, type UpdatesOptions } from './updates.ts';

/** Fixed, because the page keeps unsent answers under its address. */
export const OWN_PORT = Number(process.env.ACADMATE_OWN_PORT) || 4702;
const CHECK_MS = 60 * 60_000;
const MAX_BODY = 1024 * 1024;

/** Each entry runs once, in order. Add to the end; never change one that has shipped. */
const MIGRATIONS = [`
  CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE packs (subjectId TEXT PRIMARY KEY, packId TEXT NOT NULL, kind TEXT NOT NULL, data BLOB NOT NULL, key BLOB NOT NULL) STRICT;
  CREATE TABLE attempts (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, questions INTEGER NOT NULL,
    startedAt INTEGER NOT NULL, limitMs INTEGER, usedMs INTEGER NOT NULL, submittedAt INTEGER, result TEXT,
    paper TEXT NOT NULL, answers TEXT NOT NULL, rev INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX attempts_user ON attempts(userId, startedAt);
`];

export function sqliteStore(file: string): PersonalStore & { close: () => void } {
  const db = openDb(file, MIGRATIONS);
  const summary = ({ result, ...r }: any): AttemptSummary => ({ ...r, result: result && JSON.parse(result) });
  return {
    get: async (name) => (db.prepare('SELECT value FROM settings WHERE name = ?').get(name) as { value: string } | undefined)?.value ?? null,
    set: async (name, value) => void db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value').run(name, value),
    packs: async () => (db.prepare('SELECT * FROM packs').all() as any[]).map((p) => ({ ...p, data: new Uint8Array(p.data), key: new Uint8Array(p.key) }) as SavedPack),
    putPack: async (p) => void db.prepare('INSERT OR REPLACE INTO packs VALUES (?, ?, ?, ?, ?)').run(p.subjectId, p.packId, p.kind, p.data, p.key),
    attempts: async (userId) => db.prepare('SELECT id, userId, kind, title, questions, startedAt, limitMs, usedMs, submittedAt, result FROM attempts WHERE userId = ?').all(userId).map(summary),
    attempt: async (id) => {
      const row = db.prepare('SELECT * FROM attempts WHERE id = ?').get(id) as any;
      return row ? ({ ...summary(row), paper: JSON.parse(row.paper), answers: JSON.parse(row.answers) } as Attempt) : null;
    },
    addAttempt: async (a) => void db.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(a.id, a.userId, a.kind, a.title, a.questions, a.startedAt, a.limitMs, a.usedMs, a.submittedAt, a.result && JSON.stringify(a.result), JSON.stringify(a.paper), JSON.stringify(a.answers), a.rev),
    saveAttempt: async (a) => void db.prepare('UPDATE attempts SET usedMs = ?, submittedAt = ?, result = ?, answers = ?, rev = ? WHERE id = ?')
      .run(a.usedMs, a.submittedAt, a.result && JSON.stringify(a.result), JSON.stringify(a.answers), a.rev, a.id),
    close: () => db.close(),
  };
}

export interface RunningOwn { engine: Personal; server: Server; stop: () => Promise<void> }

/** Only this PC can reach it, and with a `key` only the window that holds it: another Windows account here could otherwise open this student's work in a browser. */
export async function startOwn(o: { folder: string; ui: string; port?: number; key?: string; engine: Omit<PersonalOptions, 'store' | 'platform'>; updates?: UpdatesOptions | null }): Promise<RunningOwn> {
  mkdirSync(o.folder, { recursive: true });
  const store = sqliteStore(join(o.folder, 'practice.db'));
  let engine: Personal;
  let updates: Updates | null = null;
  const files = screens(o.ui);
  try {
    engine = await Personal.open({ ...o.engine, platform: 'windows', store });
  } catch (err) {
    store.close();
    throw err;
  }
  if (o.updates) {
    updates = new Updates(o.updates, { examOn: () => false, backUp: async () => {} });
    await updates.open().catch((err) => console.error('updates could not open', err));
  }
  const server = createServer(async (req, res) => {
    // Another website in a browser here could otherwise reach this under a name of its own.
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host ?? '')) return void res.writeHead(403).end();
    const path = (req.url ?? '/').split('?')[0];
    if (!path.startsWith('/api/')) return files(req, res);
    if (o.key && !sameKey(req.headers.cookie, o.key)) return void res.writeHead(403).end();
    let status = 200;
    let out: unknown;
    try {
      const body = req.method === 'POST' ? await readBody(req) : {};
      out = (await (path.startsWith('/api/updates') ? update(updates, `${req.method} ${path}`) : engine.handle(req.method ?? 'GET', path.slice(4), body))) ?? { ok: true };
    } catch (err) {
      const known = err instanceof EngineError;
      if (!known) console.error(req.method, path, err);
      status = known ? (err.code === 'not-found' ? 404 : 409) : 500;
      out = known ? { code: err.code, message: err.message } : { code: 'failed', message: 'Something went wrong. Try again.' };
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify(out));
  });
  try {
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(o.port ?? OWN_PORT, '127.0.0.1', done);
    });
  } catch (err) {
    await engine.close();
    store.close();
    throw err;
  }
  const check = () => {
    void engine.check().catch((err) => console.error('account check failed', err));
    void updates?.check();
  };
  const first = setTimeout(check, 5000);
  const checking = setInterval(check, CHECK_MS);
  return {
    engine, server,
    stop: async () => {
      clearTimeout(first);
      clearInterval(checking);
      await new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      });
      await engine.close();
      store.close();
    },
  };
}

export const KEY_COOKIE = 'acadmate-own';
function sameKey(cookies: string | undefined, key: string): boolean {
  const sent = (cookies ?? '').split(/;\s*/).find((c) => c.startsWith(`${KEY_COOKIE}=`))?.slice(KEY_COOKIE.length + 1) ?? '';
  return sent.length === key.length && timingSafeEqual(Buffer.from(sent), Buffer.from(key));
}

function update(updates: Updates | null, what: string): unknown {
  switch (what) {
    case 'GET /api/updates': return updates?.view() ?? null;
    case 'POST /api/updates/check': return updates?.look();
    case 'POST /api/updates/download': return updates?.startDownload();
    case 'POST /api/updates/install': return updates?.install();
  }
  throw new EngineError('not-found', 'Not found.');
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  // Browsers only send this type across sites after asking, and we never say yes.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new EngineError('bad-request', 'Send JSON.');
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY) throw new EngineError('too-big', 'That is too much to send at once.');
    parts.push(part);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Falls through.
  }
  throw new EngineError('bad-request', 'Send JSON.');
}
