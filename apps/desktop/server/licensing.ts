/**
 * The school's licence and questions. Needs internet to activate and to update;
 * everything else works from the signed file kept on this PC.
 */
import { createHash } from 'node:crypto';
import { EngineError, canStartExams, licenceStatus, readLicence, type Licence, type LicenceStatus } from '../../core/src/index.ts';
import type { School } from './school.ts';

const DAY_MS = 24 * 60 * 60_000;
/** Gives up when nothing arrives for this long. Slow internet is fine. */
const SILENT_MS = 60_000;
/** What an automatic check keeps to itself: no internet, or an exam, is normal. */
const NORMAL = ['offline', 'online', 'exam-on'];
const BIGGEST_PACK = 300 * 1024 * 1024;

export interface LicensingOptions {
  /** Such as https://api.acadmate.com.ng/api */
  api: string;
  publicKey: string;
  machineId: string;
  machineName: string;
  appVersion: string;
  fetch?: typeof fetch;
  /** For tests. */
  pcClock?: () => number;
}

interface PackInfo {
  id: string;
  subject: { id: string; name: string };
  version: number;
  size: number;
  sha256: string;
  key: string;
}

export class Licensing {
  private readonly options: LicensingOptions;
  private school: School | null = null;
  private licence: Licence | null = null;
  private file = '';
  /** Cancelled, or moved to another PC. Says why. */
  private stopped = '';
  private updating: Promise<void> | null = null;
  private progress: { subject: string; done: number; total: number } | null = null;
  private problem = '';
  private problemCode = '';

  constructor(options: LicensingOptions) {
    this.options = options;
  }

  async attach(school: School): Promise<void> {
    this.school = school;
    this.stopped = school.setting('licenceStopped') ?? '';
    await this.read(school.setting('licence') ?? '');
  }

  // Passed to School, so they keep their `this`.
  readonly computers = (): number => (this.status() === 'none' || this.status() === 'wrong-pc' ? 0 : this.licence!.computers);
  readonly licensed = (): boolean => {
    const status = this.status();
    return status !== 'none' && status !== 'stopped' && canStartExams(status);
  };

  status(): LicenceStatus | 'none' | 'stopped' {
    if (!this.licence || !this.school) return 'none';
    return this.stopped ? 'stopped' : licenceStatus(this.licence, this.options.machineId, this.school.now());
  }

  /** For the staff screens. */
  view() {
    const l = this.licence;
    return {
      status: this.status(),
      stopped: this.stopped,
      school: l?.school ?? null,
      computers: l?.computers ?? 0,
      endsAt: l?.endsAt ?? null,
      graceEndsAt: l ? new Date(Date.parse(l.endsAt) + l.graceDays * DAY_MS).toISOString() : null,
      updatedAt: Number(this.school?.setting('updatedAt') ?? 0) || null,
      updating: this.updating !== null,
      progress: this.progress,
      problem: this.problem,
    };
  }

  /** Checks the key online, then downloads the questions in the background. */
  async activate(key: unknown): Promise<void> {
    if (typeof key !== 'string' || !key.trim() || key.length > 60) throw new EngineError('bad-key', 'Enter your licence key.');
    await this.fetchLicence(key.trim());
    this.startUpdate();
  }

  startUpdate(): void {
    if (this.updating) return;
    if (this.needSchool().examOn()) throw new EngineError('exam-on', 'Wait until the exam is over, then update.');
    this.problem = '';
    this.problemCode = '';
    this.updating = this.update()
      .catch((err) => {
        this.problem = err instanceof EngineError ? err.message : 'The update stopped. Try again.';
        this.problemCode = err instanceof EngineError ? err.code : '';
        if (err instanceof EngineError && (err.code === 'LICENCE_REVOKED' || err.code === 'LICENCE_MOVED')) this.stop(err.message);
        if (!(err instanceof EngineError)) console.error('update failed', err);
      })
      .finally(() => {
        this.updating = null;
        this.progress = null;
      });
  }

  /** Quietly picks up a renewal or new questions, when there is internet and no exam. */
  async check(): Promise<void> {
    const school = this.needSchool();
    const last = Number(school.setting('updatedAt') ?? 0);
    if (this.updating || this.status() === 'none' || school.examOn() || school.now() - last < DAY_MS) return;
    this.startUpdate();
    await this.updating;
    if (NORMAL.includes(this.problemCode)) this.problem = '';
  }

  async finished(): Promise<void> {
    await this.updating;
  }

  private async update(): Promise<void> {
    const school = this.needSchool();
    const key = school.setting('licenceKey');
    if (!key) throw new EngineError('bad-key', 'Enter your licence key.');
    await this.fetchLicence(key);
    const { packs } = await this.ask('/app/packs', { headers: { 'x-licence': this.file }, signal: AbortSignal.timeout(SILENT_MS) })
      .then((res) => res.json() as Promise<{ packs: PackInfo[] }>)
      .catch((err) => { throw err instanceof EngineError ? err : offline(); });
    const have = school.packVersions();
    const wanted = packs.filter((p) => have.get(p.subject.id) !== p.version);
    for (const [i, pack] of wanted.entries()) {
      // An exam may have been opened since. What is already here stays.
      if (school.examOn()) throw new EngineError('exam-on', 'The update stopped for the exam. Update again afterwards.');
      this.progress = { subject: pack.subject.name, done: i, total: wanted.length };
      const data = await this.download(pack);
      if (createHash('sha256').update(data).digest('hex') !== pack.sha256) throw new EngineError('pack-damaged', `${pack.subject.name} did not download properly. Try again.`);
      await school.addPack(pack.version, data, new Uint8Array(Buffer.from(pack.key, 'base64')));
    }
    school.setSetting('updatedAt', String(school.now()));
  }

  private async download(pack: PackInfo): Promise<Uint8Array<ArrayBuffer>> {
    if (!Number.isInteger(pack.size) || pack.size < 1 || pack.size > BIGGEST_PACK) throw new EngineError('pack-damaged', `${pack.subject.name} can't be downloaded. Update the app.`);
    const stop = new AbortController();
    let timer = setTimeout(() => stop.abort(), SILENT_MS);
    try {
      const res = await this.ask(`/app/packs/${encodeURIComponent(pack.id)}`, { headers: { 'x-licence': this.file }, signal: stop.signal });
      const data = new Uint8Array(pack.size);
      let at = 0;
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(timer);
        timer = setTimeout(() => stop.abort(), SILENT_MS);
        if (at + part.length > pack.size) break;
        data.set(part, at);
        at += part.length;
      }
      return data;
    } catch (err) {
      throw err instanceof EngineError ? err : offline();
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchLicence(key: string): Promise<void> {
    const school = this.needSchool();
    const { machineId, machineName, appVersion } = this.options;
    let body: { licence: string };
    try {
      const res = await this.ask('/app/licences/activate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key, machineId, machineName: machineName.slice(0, 80), appVersion }),
        signal: AbortSignal.timeout(30_000),
      });
      body = (await res.json()) as { licence: string };
    } catch (err) {
      // Only about the licence this PC already uses, not a mistyped one.
      if (err instanceof EngineError && (err.code === 'LICENCE_REVOKED' || err.code === 'LICENCE_IN_USE') && key === school.setting('licenceKey')) this.stop(err.message);
      if (err instanceof EngineError && err.code !== 'offline') throw err;
      throw (await this.wrongDate()) ?? offline();
    }
    const licence = await readLicence(String(body.licence), this.options.publicKey);
    if (!licence || licence.machineId !== machineId) throw new EngineError('bad-licence', 'The licence could not be checked. Update the app and try again.');
    school.setSetting('licence', body.licence);
    school.setSetting('licenceKey', key);
    this.stop('');
    await this.read(body.licence);
    // Signed by us just now, so it is the right time even when this PC's clock is wrong.
    school.trustTime(Date.parse(licence.issuedAt));
  }

  /**
   * With the date far out, Windows rejects every secure site and it looks like no
   * internet. Plain HTTP still gives the time. It isn't signed, so it is only used
   * for this message, never to set the clock.
   */
  private async wrongDate(): Promise<EngineError | null> {
    try {
      const res = await fetch(this.options.api.replace(/^https:/, 'http:'), { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(8000) });
      const real = Date.parse(res.headers.get('date') ?? '');
      if (!(Math.abs(real - this.pcTime()) > DAY_MS)) return null;
      const shown = new Date(this.pcTime()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      return new EngineError('wrong-date', `This computer's date is wrong. It says ${shown}. Correct it in Windows, then try again.`);
    } catch {
      return null;
    }
  }

  private pcTime(): number {
    return (this.options.pcClock ?? Date.now)();
  }

  private stop(why: string): void {
    this.stopped = why;
    this.needSchool().setSetting('licenceStopped', why);
  }

  private async read(file: string): Promise<void> {
    this.file = file;
    this.licence = file ? await readLicence(file, this.options.publicKey) : null;
  }

  private async ask(path: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await (this.options.fetch ?? fetch)(this.options.api + path, init);
    } catch {
      throw offline();
    }
    if (res.ok) return res;
    const body = (await res.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
    if (res.status >= 500 || typeof body?.message !== 'string') throw new EngineError('online', 'Acadmate online is not answering. Try again later.');
    throw new EngineError(typeof body.error === 'string' && /^[A-Z_]+$/.test(body.error) ? body.error : 'online', body.message);
  }

  private needSchool(): School {
    if (!this.school) throw new Error('attach() first');
    return this.school;
  }
}

const offline = () => new EngineError('offline', 'This computer can’t reach the internet. Connect it and try again.');
