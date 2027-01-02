/**
 * Practice on a student's own PC or phone. Links to their Acadmate account, downloads
 * the subjects they choose, and then works without internet. It knows nothing about
 * Windows or Android: each gives it a place to keep things and a way to reach the internet.
 */
import { fromBase64 } from './bytes.ts';
import { latestTime, passStatus, readPass, type Pass } from './licence.ts';
import { mark, type Result, type Tally } from './marking.ts';
import { openPack } from './pack.ts';
import { drawMock, drawPractice } from './papers.ts';
import { forStudent, orderFor } from './student-paper.ts';
import { EngineError, has, type PackContents, type PackQuestion } from './types.ts';

const DAY_MS = 24 * 60 * 60_000;
const SILENT_MS = 60_000;
const BIGGEST_PACK = 300 * 1024 * 1024;
/** The app asks for the time left every 2 seconds. A longer gap means it was closed or asleep, which costs nothing. */
const LONGEST_GAP = 90_000;
const SAVE_TIME_MS = 10_000;
/** How long an answer picked before the time ran out may take to arrive. */
const LATE_MS = 60_000;
const SEEN_EVERY_MS = 10 * 60_000;
const ENGLISH = 'ENG';
/** Too few questions say nothing about a topic. */
const ENOUGH = 5;
const MOST_QUESTIONS = 100;

type Kind = 'FULL' | 'SAMPLE';
interface PackInfo { id: string; subject: { id: string; code: string; name: string }; version: number; questions: number; size: number; sha256: string; key: string }
interface Manifest { kind: Kind; packs: PackInfo[] }

export interface SavedPack { subjectId: string; packId: string; kind: Kind; data: Uint8Array<ArrayBuffer>; key: Uint8Array<ArrayBuffer> }
/** A question as it was when asked, so an update can't change a paper someone has sat. */
type Asked = PackQuestion & { subject: { id: string; name: string }; topic: { id: string; name: string } | null; picture: { type: string; base64: string } | null };
export type AttemptKind = 'mock' | 'timed' | 'study';
export interface AttemptSummary {
  id: string;
  userId: string;
  kind: AttemptKind;
  title: string;
  questions: number;
  startedAt: number;
  /** Null when there is no clock. */
  limitMs: number | null;
  usedMs: number;
  submittedAt: number | null;
  result: Result | null;
}
export interface Attempt extends AttemptSummary { paper: Asked[]; answers: Record<string, string | null>; rev: number }

/** Where things are kept. SQLite on a PC and on a phone. */
export interface PersonalStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  packs(): Promise<SavedPack[]>;
  /** Replaces the subject's last one. */
  putPack(pack: SavedPack): Promise<void>;
  attempts(userId: string): Promise<AttemptSummary[]>;
  attempt(id: string): Promise<Attempt | null>;
  addAttempt(attempt: Attempt): Promise<void>;
  /** Everything but the paper, which never changes. */
  saveAttempt(attempt: Attempt): Promise<void>;
}

export interface PersonalOptions {
  /** Such as https://api.acadmate.com.ng/api */
  api: string;
  publicKey: string;
  deviceName: string;
  platform: 'windows' | 'android';
  appVersion: string;
  store: PersonalStore;
  fetch?: typeof fetch;
  clock?: () => number;
  /** Counts on by itself, whatever the date is set to. */
  ticks?: () => number;
  pollMs?: number;
  /** This `fetch` answers only once everything has arrived, so nobody can tell slow from stopped. It must give up by itself. */
  arrivesWhole?: boolean;
  silentMs?: number;
}

const fail = (code: string, message: string) => new EngineError(code, message);
const offline = () => fail('offline', 'No internet, or it stopped. Connect, then try again.');

export class Personal {
  private readonly o: PersonalOptions;
  private readonly clock: () => number;
  /** Put right whenever we go online, as a wrong date would spoil the 30 days. */
  private shift = 0;
  private seenAt = 0;
  /** When `seenAt` was true, by the ticks. */
  private seenTick = 0;
  private readonly ticks: () => number;
  private token = '';
  private pass: Pass | null = null;
  private manifest: Manifest | null = null;
  private readonly packs = new Map<string, { packId: string; kind: Kind; contents: PackContents }>();
  private wanted = new Set<string>();
  private link: { code: string; secret: string; expiresAt: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private job: Promise<void> | null = null;
  private progress: { subject: string; done: number; total: number } | null = null;
  private problem = '';
  private checkedAt = 0;
  /** Papers being written, so a question isn't read from the disk each time. */
  private readonly open = new Map<string, { attempt: Attempt; lookedAt: number; savedUsed: number }>();
  private closed = false;
  /** Finished papers the website has. */
  private sent = new Set<string>();
  private sending: Promise<void> | null = null;
  /** Papers handed in when the time ran out, and when. An answer picked just before may still be on its way. */
  private readonly timedOut = new Map<string, number>();
  /** The last thing asked of each paper. One at a time, so an answer can't slip in while it is being marked. */
  private readonly turns = new Map<string, Promise<unknown>>();

  private constructor(options: PersonalOptions) {
    this.o = options;
    this.clock = options.clock ?? Date.now;
    const ticks = options.ticks ?? (() => performance.now());
    // Whole milliseconds, as that is how times are stored.
    this.ticks = () => Math.round(ticks());
    this.seenTick = this.ticks();
  }

  static async open(options: PersonalOptions): Promise<Personal> {
    const p = new Personal(options);
    const { store } = options;
    p.shift = Number(await store.get('shift')) || 0;
    p.seenAt = Number(await store.get('seenAt')) || 0;
    p.token = (await store.get('token')) ?? '';
    p.pass = await readPass((await store.get('pass')) ?? '', options.publicKey);
    p.manifest = JSON.parse((await store.get('manifest')) || 'null');
    p.wanted = new Set(JSON.parse((await store.get('wanted')) || '[]'));
    p.sent = new Set(JSON.parse((await store.get('sent')) || '[]'));
    for (const saved of await store.packs()) {
      try {
        p.packs.set(saved.subjectId, { packId: saved.packId, kind: saved.kind, contents: await openPack(saved.data, saved.key) });
      } catch (err) {
        // One damaged subject must not stop the rest. It downloads again.
        console.error('a saved subject could not be opened', err);
      }
    }
    return p;
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    for (const { attempt } of this.open.values()) await this.o.store.saveAttempt(attempt);
  }

  /** A flat battery sets the date back at each start. Time then goes on from the last we saw. */
  now(): number {
    return Math.round(latestTime(this.clock() + this.shift, this.seenAt && this.seenAt + this.ticks() - this.seenTick));
  }

  /** Remembered, so setting the clock back doesn't bring old days back. */
  private async seen(): Promise<void> {
    const now = this.now();
    if (now - this.seenAt < SEEN_EVERY_MS) return;
    this.seenAt = now;
    this.seenTick = this.ticks();
    await this.save('seenAt', String(now));
  }

  // ─── The account ───────────────────────────────────────────────────────────

  private status(): 'none' | 'premium' | 'free' | 'go-online' {
    return this.token && this.pass ? passStatus(this.pass, this.now()) : 'none';
  }

  async startLink(): Promise<void> {
    if (this.token) throw fail('linked', 'This app is already linked.');
    const { deviceName, platform, appVersion } = this.o;
    const { code, secret, expiresAt } = await this.ask<{ code: string; secret: string; expiresAt: string }>('/app/link/start', { body: { deviceName: deviceName.slice(0, 60) || 'My computer', platform, appVersion } });
    // Counted from now on this PC, whose clock may be wrong.
    this.link = { code, secret, expiresAt: this.clock() + Math.min(10 * 60_000, Math.max(60_000, Date.parse(expiresAt) - this.now())) };
    this.problem = '';
    this.waitForLink();
  }

  private waitForLink(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      const link = this.link;
      if (!link || this.closed) return;
      try {
        const { status } = await this.ask<{ status: string }>('/app/link/poll', { body: { secret: link.secret } });
        if (this.link !== link || this.closed) return;
        if (status === 'linked') {
          // Kept at once: the website already counts this as one of the student's two devices.
          await this.save('token', (this.token = link.secret));
          this.link = null;
          this.startUpdate();
          return;
        }
        if (status !== 'waiting') this.link = null;
      } catch (err) {
        // No internet for a moment. The code may still be used.
        if (!(err instanceof EngineError)) console.error('linking failed', err);
        if (this.clock() > link.expiresAt) this.link = null;
      }
      if (this.link) this.waitForLink();
    }, this.o.pollMs ?? 3000);
  }

  /** A fresh pass and the list of subjects. */
  private async refresh(): Promise<void> {
    if (!this.token) throw fail('not-linked', 'Link this app to your account first.');
    const headers = { 'x-device': this.token };
    const { pass: file } = await this.ask<{ pass: string }>('/app/pass', { headers });
    const pass = await readPass(String(file), this.o.publicKey);
    if (!pass) throw fail('bad-pass', 'Your account could not be checked. Update the app and try again.');
    // Signed just now, so it is the right time.
    const now = Date.parse(pass.issuedAt);
    const wrongBy = now - this.clock();
    this.shift = Math.abs(wrongBy) < 60_000 ? 0 : wrongBy;
    await this.save('shift', String(this.shift));
    this.seenTick = this.ticks();
    await this.save('seenAt', String((this.seenAt = now)));
    await this.save('pass', file);
    this.pass = pass;
    const { kind, packs } = await this.ask<Manifest>('/app/packs', { headers });
    this.manifest = { kind, packs };
    await this.save('manifest', JSON.stringify(this.manifest));
    this.checkedAt = this.clock();
  }

  /** The website no longer knows this device. The student's work stays, and comes back if they link again. */
  private async unlink(): Promise<void> {
    await this.save('token', (this.token = ''));
    await this.save('pass', '');
    this.pass = null;
  }

  /** Once a day, without a word when there is no internet. */
  async check(): Promise<void> {
    if (!this.token || this.job) return;
    await this.sendResults();
    if (this.job || this.clock() - this.checkedAt < DAY_MS) return;
    this.startUpdate();
    await this.job;
    if (this.problem === offline().message) this.problem = '';
  }

  /** Puts finished papers in the student's results on the website. Says nothing, as it tries again later. */
  private sendResults(): Promise<void> {
    this.sending ??= this.sendEach()
      .catch((err) => { if (!(err instanceof EngineError)) console.error('results could not be sent', err); })
      .finally(() => { this.sending = null; });
    return this.sending;
  }

  /** Not the ones a last answer may still change. */
  private readonly toSend = (a: AttemptSummary) => a.submittedAt !== null && !this.sent.has(a.id) && !(this.ticks() - (this.timedOut.get(a.id) ?? -Infinity) < LATE_MS);

  private async sendEach(): Promise<void> {
    const userId = this.pass?.userId;
    if (!this.token || !userId) return;
    for (const { id } of (await this.o.store.attempts(userId)).filter(this.toSend)) {
      // An answer taken just in time may still be saving.
      await this.turns.get(id);
      const a = await this.o.store.attempt(id);
      // They may have unlinked, or someone else linked, since.
      if (!a || this.closed || this.pass?.userId !== userId || !this.token) return;
      const { kind, startedAt, submittedAt, usedMs, limitMs, answers } = a;
      try {
        await this.ask('/app/attempts', { headers: { 'x-device': this.token }, body: { id, kind, startedAt, submittedAt, usedMs, limitMs, questions: countedIn(a).map((q) => q.id), answers } });
      } catch (err) {
        // One the website won't take must not hold back the rest.
        if (err instanceof EngineError && err.code !== 'offline' && err.code !== 'DEVICE_REMOVED') continue;
        throw err;
      }
      this.sent.add(id);
      await this.save('sent', JSON.stringify([...this.sent]));
    }
  }

  // ─── Subjects ──────────────────────────────────────────────────────────────

  private info = (subjectId: string) => this.manifest?.packs.find((p) => p.subject.id === subjectId);
  /** Premium's questions stay on the disk after it ends, but don't open. */
  private usable(subjectId: string): boolean {
    const status = this.status();
    const pack = this.packs.get(subjectId);
    return !!pack && (status === 'premium' || (status === 'free' && pack.kind === 'SAMPLE'));
  }
  private bank(subjectId: string): PackContents {
    if (this.status() === 'go-online') throw fail('go-online', 'Connect to the internet to keep practising. The app checks your account every 30 days.');
    if (this.status() === 'none') throw fail('not-linked', 'Link this app to your account first.');
    if (!this.usable(subjectId)) throw fail('no-subject', 'Download this subject first.');
    return this.packs.get(subjectId)!.contents;
  }

  /** Subjects the student wants on this device. Downloads the new ones. */
  async choose(ids: unknown): Promise<void> {
    if (!Array.isArray(ids) || ids.length > 100 || !ids.every((id) => typeof id === 'string' && this.info(id))) throw fail('bad-subject', 'Choose subjects from the list.');
    for (const id of ids as string[]) this.wanted.add(id);
    await this.save('wanted', JSON.stringify([...this.wanted]));
    this.startUpdate();
  }

  startUpdate(): void {
    if (this.job) return;
    this.problem = '';
    this.job = this.update()
      .catch(async (err) => {
        if (err instanceof EngineError && err.code === 'DEVICE_REMOVED') await this.unlink();
        throw err;
      })
      .catch((err) => {
        if (!(err instanceof EngineError)) console.error('subjects could not be updated', err);
        this.problem = messageOf(err);
      })
      .finally(() => { this.job = null; this.progress = null; });
  }

  async finished(): Promise<void> {
    await this.job;
  }

  private async update(): Promise<void> {
    await this.refresh();
    void this.sendResults();
    const need = this.manifest!.packs.filter((p) => this.wanted.has(p.subject.id) && this.packs.get(p.subject.id)?.packId !== p.id);
    for (const [done, pack] of need.entries()) {
      if (this.closed) return;
      this.progress = { subject: pack.subject.name, done, total: need.length };
      const data = await this.download(pack);
      const key = fromBase64(pack.key);
      const contents = await openPack(data, key);
      if (contents.subject.id !== pack.subject.id) throw fail('pack-damaged', `${pack.subject.name} did not download properly. Try again.`);
      await this.o.store.putPack({ subjectId: pack.subject.id, packId: pack.id, kind: this.manifest!.kind, data, key });
      this.packs.set(pack.subject.id, { packId: pack.id, kind: this.manifest!.kind, contents });
    }
  }

  private async download(pack: PackInfo): Promise<Uint8Array<ArrayBuffer>> {
    if (!Number.isInteger(pack.size) || pack.size < 29 || pack.size > BIGGEST_PACK) throw fail('pack-damaged', `${pack.subject.name} can’t be downloaded. Update the app.`);
    const stop = new AbortController();
    const giveUp = () => (this.o.arrivesWhole ? undefined : setTimeout(() => stop.abort(), this.o.silentMs ?? SILENT_MS));
    let timer = giveUp();
    try {
      const res = await this.send(`/app/packs/${encodeURIComponent(pack.id)}`, { headers: { 'x-device': this.token }, signal: stop.signal });
      const data = new Uint8Array(pack.size);
      let at = 0;
      const parts = res.body!.getReader();
      for (;;) {
        const { done, value } = await parts.read().catch(() => { throw offline(); });
        if (done) break;
        clearTimeout(timer);
        timer = giveUp();
        if (at + value.length > pack.size) { at = pack.size + 1; break; }
        data.set(value, at);
        at += value.length;
      }
      if (at < pack.size) throw offline();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('');
      if (at > pack.size || hash !== pack.sha256) throw fail('pack-damaged', `${pack.subject.name} did not download properly. Try again.`);
      return data;
    } finally {
      clearTimeout(timer);
      stop.abort();
    }
  }

  // ─── What the home page shows ──────────────────────────────────────────────

  async view() {
    await this.seen();
    const status = this.status();
    const attempts = this.pass ? await this.o.store.attempts(this.pass.userId) : [];
    const done = attempts.filter((a) => a.result);
    return {
      status,
      name: this.pass?.name ?? null,
      premiumUntil: this.pass?.premiumUntil ?? null,
      /** Linked, but the account has not been read yet. */
      waiting: !!this.token && !this.pass,
      link: this.link && { code: this.link.code },
      subjects: (this.manifest?.packs ?? []).map((p) => ({
        id: p.subject.id, name: p.subject.name, english: p.subject.code === ENGLISH, questions: p.questions, size: p.size,
        ready: this.usable(p.subject.id), wanted: this.wanted.has(p.subject.id), packId: this.packs.get(p.subject.id)?.packId ?? null, newer: this.packs.has(p.subject.id) && this.packs.get(p.subject.id)!.packId !== p.id,
      })),
      updating: this.job !== null,
      progress: this.progress,
      problem: this.problem,
      unsent: attempts.filter(this.toSend).length,
      attempts: attempts.sort((a, b) => b.startedAt - a.startedAt).map(({ result, userId: _, ...a }) => ({ ...a, score: result?.score ?? null })),
      ...strengths(done.map((a) => a.result!)),
    };
  }

  /** What a subject can be narrowed to, and how many questions each choice has. */
  subject(id: string) {
    const { subject, topics, questions } = this.bank(id);
    const count = (by: (q: PackQuestion) => string | number | null, exam: string) => {
      const n = new Map<string | number, number>();
      for (const q of questions) {
        const key = by(q);
        if (key !== null && examOf(q) === exam) n.set(key, (n.get(key) ?? 0) + 1);
      }
      return n;
    };
    const exams = (['JAMB', 'WAEC', 'NECO'] as const).filter((exam) => questions.some((q) => examOf(q) === exam));
    return {
      id: subject.id, name: subject.name,
      exams: exams.map((exam) => {
        const byTopic = count((q) => q.topicId, exam);
        return {
          exam,
          questions: questions.filter((q) => examOf(q) === exam).length,
          topics: topics.filter((t) => byTopic.has(t.id)).map((t) => ({ ...t, questions: byTopic.get(t.id)! })),
          years: [...count((q) => q.year, exam)].map(([year, n]) => ({ year: Number(year), questions: n })).sort((a, b) => b.year - a.year),
        };
      }),
    };
  }

  // ─── Papers ────────────────────────────────────────────────────────────────

  async start(input: Record<string, unknown>): Promise<{ id: string; kind: AttemptKind }> {
    await this.seen();
    const kind = input.kind;
    let drawn: { questionIds: string[]; minutes: number };
    let title: string;
    let from: PackContents[];
    if (kind === 'mock') {
      if (this.status() === 'free') throw fail('premium', 'Full mock exams are part of Premium.');
      const english = this.manifest?.packs.find((p) => p.subject.code === ENGLISH)?.subject.id;
      const chosen = Array.isArray(input.subjectIds) ? input.subjectIds.map(String) : [];
      if (!english || !this.usable(english)) throw fail('no-subject', 'A JAMB mock needs Use of English. Download it first.');
      from = [english, ...chosen].map((id) => this.bank(id));
      // Just after paying, the Free plan's few questions are still here until the full set downloads.
      if ([english, ...chosen].some((id) => this.packs.get(id)!.kind !== 'FULL')) throw fail('samples', 'Your full subjects haven’t downloaded yet. Press Update subjects, then start the mock.');
      drawn = drawMock({ englishId: english, subjectIds: chosen }, metaOf(from));
      title = 'JAMB mock';
    } else if (kind === 'timed' || kind === 'study') {
      const exam = (['JAMB', 'WAEC', 'NECO'] as const).find((e) => e === input.exam) ?? 'JAMB';
      const subjectId = String(input.subjectId ?? '');
      const count = Number(input.count);
      if (!Number.isInteger(count) || count < 1 || count > MOST_QUESTIONS) throw fail('bad-count', `Choose between 1 and ${MOST_QUESTIONS} questions.`);
      from = [this.bank(subjectId)];
      const topicId = typeof input.topicId === 'string' && input.topicId ? input.topicId : null;
      const year = Number(input.year) || null;
      drawn = drawPractice({ exam, subjectId, topicId, year, count }, metaOf(from));
      title = [from[0].subject.name, exam === 'JAMB' ? '' : exam, year ?? '', from[0].topics.find((t) => t.id === topicId)?.name ?? ''].filter(Boolean).join(', ');
    } else throw fail('bad-kind', 'Choose what to practise.');

    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    const asked = new Map(from.flatMap((pack) => {
      const topics = new Map(pack.topics.map((t) => [t.id, t]));
      return pack.questions.map((q) => [q.id, (): Asked => ({
        ...q, subject: { id: pack.subject.id, name: pack.subject.name }, topic: topics.get(q.topicId ?? '') ?? null,
        picture: q.image && has(pack.images, q.image) ? pack.images[q.image] : null,
      })] as const);
    }));
    const paper = drawn.questionIds.map((q) => asked.get(q)!());
    const attempt: Attempt = {
      id, userId: this.pass!.userId, kind, title, questions: paper.length, startedAt: this.now(), limitMs: kind === 'study' ? null : drawn.minutes * 60_000,
      usedMs: 0, submittedAt: null, result: null, paper, answers: {}, rev: 0,
    };
    await this.o.store.addAttempt(attempt);
    return { id, kind };
  }

  /** Counts the time used since it was last looked at, and hands it in when the time is up. */
  private async attempt(id: string): Promise<Attempt> {
    let held = this.open.get(id);
    if (!held) {
      const attempt = await this.o.store.attempt(id);
      if (!attempt || attempt.userId !== this.pass?.userId) throw fail('no-exam', 'That paper was not found.');
      held = this.open.get(id) ?? { attempt, lookedAt: this.ticks(), savedUsed: attempt.usedMs };
      if (attempt.submittedAt === null) this.open.set(id, held);
    }
    const { attempt } = held;
    if (attempt.userId !== this.pass?.userId) throw fail('no-exam', 'That paper was not found.');
    if (attempt.submittedAt !== null) return attempt;
    const now = this.ticks();
    const gap = now - held.lookedAt;
    held.lookedAt = now;
    if (gap > 0 && gap <= LONGEST_GAP) attempt.usedMs += gap;
    if (attempt.limitMs !== null && attempt.usedMs >= attempt.limitMs) {
      attempt.usedMs = attempt.limitMs;
      await this.finish(attempt);
      this.timedOut.set(id, now);
    } else if (attempt.usedMs - held.savedUsed >= SAVE_TIME_MS) {
      held.savedUsed = attempt.usedMs;
      await this.o.store.saveAttempt(attempt);
    }
    return attempt;
  }

  private async finish(attempt: Attempt): Promise<void> {
    if (attempt.submittedAt !== null) return;
    const counted = countedIn(attempt);
    if (!counted.length) throw fail('nothing-yet', 'Answer a question first.');
    const over = { submittedAt: this.now(), result: mark(counted, attempt.answers) };
    // Saved first. If that fails, it is still open and can be handed in again.
    await this.o.store.saveAttempt({ ...attempt, ...over });
    Object.assign(attempt, over);
    this.open.delete(attempt.id);
  }

  private async writing(id: string): Promise<Attempt> {
    const attempt = await this.attempt(id);
    if (attempt.submittedAt !== null) throw fail('not-writing', 'This paper is finished.');
    return attempt;
  }

  /** A timed paper already open may be finished. Opening one, or studying on, needs the account checked. */
  private current(): void {
    if (this.status() === 'go-online') throw fail('go-online', 'Connect to the internet to keep practising. The app checks your account every 30 days.');
  }

  /** The same answer a school's main PC gives, so the same exam screen works here. */
  private async state(id: string) {
    const a = await this.attempt(id);
    return {
      title: a.title, questions: a.questions, minutes: Math.round((a.limitMs ?? 0) / 60_000), phase: a.submittedAt === null ? 'running' : 'ended',
      waiting: false, submitted: a.submittedAt !== null, thisPc: true, handovers: 0, late: null, timeLeft: a.limitMs === null ? null : a.limitMs - a.usedMs,
    };
  }

  /** Nothing here says which option is right. */
  private async paper(id: string) {
    const a = await this.writing(id);
    this.current();
    const byId = new Map(a.paper.map((q) => [q.id, q]));
    const order = orderFor(a.paper.map((q) => ({ id: q.id, subjectId: q.subject.id })), null);
    const shown = order.map((q) => ({ ...forStudent(byId.get(q)!, a.id), subject: byId.get(q)!.subject }));
    return { title: a.title, questions: shown, answers: a.answers, rev: a.rev, ...(a.kind === 'study' ? { told: Object.keys(a.answers).map((q) => this.explain(byId.get(q)!)) } : {}) };
  }

  private async picture(id: string, questionId: string) {
    const picture = (await this.attempt(id)).paper.find((q) => q.id === questionId)?.picture;
    if (!picture) throw fail('no-picture', 'That question has no picture.');
    return picture;
  }

  private async answer(id: string, input: Record<string, any>): Promise<void> {
    const late = this.ticks() - (this.timedOut.get(id) ?? -Infinity) < LATE_MS;
    const a = await (late ? this.attempt(id) : this.writing(id));
    if (a.kind === 'study') throw fail('not-writing', 'Answer one question at a time here.');
    const { answers, rev } = input;
    if (!answers || typeof answers !== 'object' || !Number.isInteger(rev)) throw fail('bad-answer', 'That answer could not be saved.');
    for (const [q, option] of Object.entries(answers)) this.allowed(a, q, option);
    const next = { ...a, answers: { ...a.answers, ...answers }, rev: Math.max(a.rev, rev) };
    if (a.submittedAt !== null) next.result = mark(countedIn(next), next.answers);
    await this.o.store.saveAttempt(next);
    Object.assign(a, next);
  }

  private allowed(a: Attempt, questionId: string, optionId: unknown): Asked {
    const q = a.paper.find((x) => x.id === questionId);
    if (!q || !(optionId === null || q.options.some((o) => o.id === optionId))) throw fail('bad-answer', 'That answer is not on this paper.');
    return q;
  }

  /** While studying: takes the first answer, then says what is right and why. */
  private async tell(id: string, input: Record<string, any>) {
    const a = await this.writing(id);
    if (a.kind !== 'study') throw fail('not-writing', 'Answers show after you submit.');
    this.current();
    const q = this.allowed(a, String(input.questionId), input.optionId ?? '');
    if (!a.answers[q.id]) {
      const answers = { ...a.answers, [q.id]: input.optionId };
      await this.o.store.saveAttempt({ ...a, answers });
      a.answers = answers;
    }
    return { ...this.explain(q), chosen: a.answers[q.id] };
  }
  private explain = (q: Asked) => ({ id: q.id, right: q.options.find((o) => o.isCorrect)!.id, explanation: q.explanation });

  /** Everything, once it is handed in. */
  private async review(id: string) {
    const a = await this.attempt(id);
    if (a.submittedAt === null) throw fail('not-over', 'Submit this paper first.');
    // The right answers are on the screen now.
    this.timedOut.delete(id);
    void this.sendResults();
    return {
      id: a.id, title: a.title, kind: a.kind, result: a.result!, usedMs: a.usedMs, limitMs: a.limitMs, submittedAt: a.submittedAt,
      questions: countedIn(a).map((q) => ({ ...forStudent(q, a.id), subject: q.subject, topic: q.topic?.name ?? null, year: q.year, ...this.explain(q), chosen: a.answers[q.id] ?? null })),
    };
  }

  // ─── What the screens ask for ──────────────────────────────────────────────

  /** One door for both apps: a small web server on a PC, a direct call on a phone. */
  async handle(method: string, path: string, body: Record<string, any> = {}): Promise<unknown> {
    const [, area, id = '', what = '', item = ''] = path.match(/^\/(own|student\/exams)(?:\/([\w-]+))?(?:\/([\w-]+))?(?:\/([\w-]+))?$/) ?? [];
    const key = `${method} ${area === 'own' ? `/${[id, what && ':id'].filter(Boolean).join('/')}` : what}`;
    if (area === 'own') {
      switch (key) {
        case 'GET /': return this.view();
        case 'POST /link': return this.startLink();
        case 'POST /subjects': return this.choose(body.ids);
        case 'POST /update': return this.startUpdate();
        case 'POST /start': return this.start(body);
        case 'GET /subject/:id': return this.subject(what);
      }
    } else if (area) {
      const turn = (this.turns.get(id) ?? Promise.resolve()).then(() => this.onPaper(key, id, item, body));
      const settled = turn.catch(() => {});
      this.turns.set(id, settled);
      try {
        return await turn;
      } finally {
        if (this.turns.get(id) === settled) this.turns.delete(id);
      }
    }
    throw fail('not-found', 'Not found.');
  }

  private async onPaper(key: string, id: string, item: string, body: Record<string, any>): Promise<unknown> {
    switch (key) {
      case 'GET state': return this.state(id);
      case 'GET paper': return this.paper(id);
      case 'GET pictures': return this.picture(id, item);
      case 'POST answers': return this.answer(id, body);
      case 'POST tell': return this.tell(id, body);
      case 'POST submit': return this.finish(await this.writing(id));
      case 'GET review': return this.review(id);
    }
    throw fail('not-found', 'Not found.');
  }

  // ─── The internet ──────────────────────────────────────────────────────────

  private save = (name: string, value: string) => this.o.store.set(name, value);

  private async ask<T>(path: string, o: { headers?: Record<string, string>; body?: unknown }): Promise<T> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 30_000);
    try {
      const res = await this.send(path, {
        method: o.body ? 'POST' : 'GET', headers: { ...(o.body ? { 'content-type': 'application/json' } : {}), ...o.headers },
        body: o.body ? JSON.stringify(o.body) : undefined, signal: stop.signal,
      });
      // A WiFi sign-in page answers everything with itself.
      return (await res.json().catch(() => { throw offline(); })) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await (this.o.fetch ?? fetch)(this.o.api + path, { ...init, cache: 'no-store' });
    } catch {
      throw offline();
    }
    if (res.ok) return res;
    const said = (await res.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
    if (said && typeof said.message === 'string' && res.status < 500) throw fail(typeof said.error === 'string' ? said.error : 'refused', said.message);
    throw fail('online', 'Acadmate’s website is having trouble. Try again in a few minutes.');
  }
}

const messageOf = (err: unknown) => (err instanceof EngineError ? err.message : 'Something went wrong. Check that this device has space, then try again.');
/** Stopping early while studying is fine, so only what was answered counts there. */
const countedIn = (a: Attempt) => (a.kind === 'study' ? a.paper.filter((q) => a.answers[q.id]) : a.paper);
/** Questions with no exam set count as JAMB, as they do when papers are drawn. */
const examOf = (q: PackQuestion) => q.examType ?? 'JAMB';
const metaOf = (packs: PackContents[]) => packs.flatMap((p) => p.questions.map((q) => ({ id: q.id, subjectId: p.subject.id, topicId: q.topicId, proseTextId: q.proseTextId, examType: q.examType, year: q.year })));

function strengths(results: Result[]) {
  const add = (to: Map<string, Tally & { name: string }>, key: string, t: Tally & { name: string }) => {
    const sum = to.get(key) ?? { name: t.name, correct: 0, total: 0 };
    to.set(key, { name: t.name, correct: sum.correct + t.correct, total: sum.total + t.total });
  };
  const subjects = new Map<string, Tally & { name: string }>();
  const topics = new Map<string, Tally & { name: string }>();
  for (const r of results) {
    for (const s of r.subjects) add(subjects, s.subjectId, s);
    for (const t of r.topics) add(topics, t.topicId, t);
  }
  const rate = (t: Tally) => t.correct / t.total;
  return {
    strengths: [...subjects.values()].sort((a, b) => a.name.localeCompare(b.name)),
    weakTopics: [...topics.values()].filter((t) => t.total >= ENOUGH && rate(t) < 0.5).sort((a, b) => rate(a) - rate(b)).slice(0, 8),
  };
}
