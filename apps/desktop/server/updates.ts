/**
 * Newer versions of the app. A small signed notice on our website says what the newest
 * is. Nothing big downloads until an admin asks, because schools pay for their data.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EngineError, newerVersion, readRelease, type Release } from '../../core/src/index.ts';

const DAY_MS = 24 * 60 * 60_000;
/** Gives up when nothing arrives for this long. Slow internet is fine. */
const SILENT_MS = 60_000;
const BIGGEST = 500 * 1024 * 1024;

export interface UpdatesOptions {
  /** The signed notice. */
  url: string;
  publicKey: string;
  version: string;
  /** Only this Windows account can write here, so nobody else can swap the file before it runs. */
  folder: string;
  /** Opens the installer. The app then closes, and the installer opens the new one. */
  install: (file: string) => Promise<void>;
  fetch?: typeof fetch;
  silentMs?: number;
}

/** What the rest of the app lends it. */
export interface Around { examOn: () => boolean; backUp: () => Promise<void> }

const NOTICE_MAX = 20_000;
/** A notice is short. Whatever else answers, such as a WiFi sign-in page, isn't downloaded whole. */
async function readStart(res: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    const from = res.body?.getReader();
    while (from && size <= NOTICE_MAX) {
      const { done, value } = await from.read();
      if (done) break;
      parts.push(value);
      size += value.length;
    }
    if (size > NOTICE_MAX) void from?.cancel().catch(() => {});
  } catch {
    throw offline();
  }
  return Buffer.concat(parts).subarray(0, NOTICE_MAX).toString('utf8');
}

export class Updates {
  private readonly options: UpdatesOptions;
  private readonly around: Around;
  private latest: Release | null = null;
  private checkedAt = 0;
  private doing: 'nothing' | 'checking' | 'downloading' | 'installing' = 'nothing';
  private job: Promise<void> | null = null;
  private got = 0;
  private ready = false;
  private problem = '';

  constructor(options: UpdatesOptions, around: Around) {
    this.options = options;
    this.around = around;
  }

  /** Picks up where the last run left off. */
  async open(): Promise<void> {
    await mkdir(this.options.folder, { recursive: true });
    const saved = await readFile(this.notice(), 'utf8').catch(() => '');
    const release = saved ? await readRelease(saved, this.options.publicKey) : null;
    if (!usable(release) || newerVersion(this.options.version, release.version)) return;
    this.latest = release;
    this.ready = await this.whole(this.file(release), release);
    this.got = this.ready ? release.size : await sizeOf(this.part(release));
  }

  view() {
    const l = this.latest;
    return {
      version: this.options.version,
      newer: l && newerVersion(l.version, this.options.version) ? { version: l.version, notes: l.notes } : null,
      /** The installer for student PCs, which may be this same version. */
      size: l?.size ?? 0,
      got: this.got,
      ready: this.ready,
      doing: this.doing,
      checkedAt: this.checkedAt || null,
      problem: this.problem,
    };
  }

  /** Once a day, without a word when there is no internet. */
  async check(): Promise<void> {
    if (this.doing !== 'nothing' || this.around.examOn() || Date.now() - this.checkedAt < DAY_MS) return;
    await this.look().catch(() => {});
  }

  /** An admin pressed the button, so problems are told. */
  async look(): Promise<void> {
    this.mustBeFree();
    this.doing = 'checking';
    this.problem = '';
    try {
      const res = await this.ask(this.options.url, AbortSignal.timeout(30_000));
      // Nothing has been released yet.
      if (res.status !== 404) {
        if (!res.ok) throw offline();
        const text = await readStart(res);
        const release = await readRelease(text, this.options.publicKey);
        // WiFi with a sign-in page answers everything with that page.
        if (!usable(release)) throw new EngineError('bad-release', 'The answer about updates could not be trusted. Check that the internet works, then try again.');
        await this.take(release, text);
      }
      this.checkedAt = Date.now();
    } finally {
      this.doing = 'nothing';
    }
  }

  /** In the background. Carries on from where a broken download stopped. */
  startDownload(): void {
    this.mustBeFree();
    const release = this.latest;
    if (!release) throw new EngineError('no-release', 'Check for updates first.');
    if (this.ready) return;
    if (this.around.examOn()) throw new EngineError('exam-on', 'Wait until the exam is over, then download.');
    this.doing = 'downloading';
    this.problem = '';
    this.job = this.download(release)
      .catch((err) => {
        if (!(err instanceof EngineError)) console.error('app download failed', err);
        this.problem = err instanceof EngineError ? err.message : 'The download could not be saved. Check that this computer has space, then try again.';
      })
      .finally(() => { this.doing = 'nothing'; this.job = null; });
  }

  async finished(): Promise<void> {
    await this.job;
  }

  async install(): Promise<void> {
    this.mustBeFree();
    const release = this.latest;
    if (!release || !this.ready || !newerVersion(release.version, this.options.version)) throw new EngineError('no-release', 'Download the new version first.');
    if (this.around.examOn()) throw new EngineError('exam-on', 'Finish the open exam first. Updating closes Acadmate.');
    this.doing = 'installing';
    this.problem = '';
    try {
      await this.around.backUp();
      // Checked again at the last moment, as the file has been lying on the disk.
      if (!(await this.whole(this.file(release), release))) {
        this.ready = false;
        this.got = 0;
        throw new EngineError('damaged', 'The downloaded file is damaged. Download it again.');
      }
      if (this.around.examOn()) throw new EngineError('exam-on', 'Finish the open exam first. Updating closes Acadmate.');
      await this.options.install(this.file(release));
      // Stays 'installing': the app is about to close.
    } catch (err) {
      this.doing = 'nothing';
      throw err;
    }
  }

  /** Windows may be waiting for someone's permission, and then the app closes. No exam may open in between. */
  mustNotBeInstalling(): void {
    if (this.doing === 'installing') throw new EngineError('updating', 'Acadmate is about to update. Answer the question from Windows on the main computer first. Choose No to hold the exam now.');
  }

  /** For student PCs, which have no internet. Null until it is downloaded. */
  forStudents(): { file: string; name: string; size: number } | null {
    return this.latest && this.ready && !this.around.examOn() ? { file: this.file(this.latest), name: `Acadmate-Setup-${this.latest.version}.exe`, size: this.latest.size } : null;
  }

  private async take(release: Release, text: string): Promise<void> {
    // An old notice, replayed by someone, must not hide or replace what we know.
    if (newerVersion(this.options.version, release.version) || (this.latest && newerVersion(this.latest.version, release.version))) return;
    if (this.latest?.sha256 !== release.sha256) {
      this.ready = false;
      const keep = [this.part(release), this.file(release)];
      for (const name of await readdir(this.options.folder)) {
        const path = join(this.options.folder, name);
        if (/^Acadmate-Setup-.*\.(exe|part)$/.test(name) && !keep.includes(path)) await rm(path, { force: true });
      }
      this.ready = await this.whole(this.file(release), release);
      this.got = this.ready ? release.size : await sizeOf(this.part(release));
    }
    this.latest = release;
    await writeFile(`${this.notice()}.new`, text);
    await rename(`${this.notice()}.new`, this.notice());
  }

  private async download(release: Release): Promise<void> {
    const part = this.part(release);
    let at = await sizeOf(part);
    if (at > release.size) at = 0;
    if (at < release.size) {
      const stop = new AbortController();
      const silent = this.options.silentMs ?? SILENT_MS;
      let timer = setTimeout(() => stop.abort(), silent);
      const file = await open(part, at ? 'r+' : 'w');
      try {
        const res = await this.ask(release.url, stop.signal, at ? { range: `bytes=${at}-` } : {});
        // 200 means the server sent it all again from the start. Any other length is a page, such as a WiFi sign-in.
        if (res.status === 200 && Number(res.headers.get('content-length')) === release.size) at = 0;
        else if (res.status !== 206 || !res.headers.get('content-range')?.startsWith(`bytes ${at}-`)) throw offline();
        await file.truncate(at);
        this.got = at;
        const parts = (res.body as unknown as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]();
        for (;;) {
          const next = await parts.next().catch(() => { throw offline(); });
          if (next.done) break;
          clearTimeout(timer);
          timer = setTimeout(() => stop.abort(), silent);
          if (this.around.examOn()) throw new EngineError('exam-on', 'The download stopped for the exam. Carry on afterwards.');
          if (at + next.value.length > release.size) { at = release.size + 1; break; }
          await file.write(next.value, 0, next.value.length, at);
          at += next.value.length;
          this.got = at;
        }
        await file.sync();
      } finally {
        clearTimeout(timer);
        stop.abort();
        await file.close();
      }
      if (at < release.size) throw offline();
    }
    if (!(await this.whole(part, release))) {
      await rm(part, { force: true });
      this.got = 0;
      throw new EngineError('damaged', 'The new version did not download properly. Try again.');
    }
    await rename(part, this.file(release));
    this.ready = true;
  }

  private async whole(path: string, release: Release): Promise<boolean> {
    if ((await sizeOf(path)) !== release.size) return false;
    const hash = createHash('sha256');
    for await (const some of createReadStream(path)) hash.update(some as Buffer);
    return hash.digest('hex') === release.sha256;
  }

  private async ask(url: string, signal: AbortSignal, headers: Record<string, string> = {}): Promise<Response> {
    try {
      return await (this.options.fetch ?? fetch)(url, { signal, headers, cache: 'no-store' });
    } catch {
      throw offline();
    }
  }

  private mustBeFree(): void {
    if (this.doing !== 'nothing') throw new EngineError('busy', 'Acadmate is already busy with an update.');
  }

  private readonly notice = () => join(this.options.folder, 'release.txt');
  private readonly file = (r: Release) => join(this.options.folder, `Acadmate-Setup-${r.version}.exe`);
  private readonly part = (r: Release) => join(this.options.folder, `Acadmate-Setup-${r.sha256.slice(0, 16)}.part`);
}

const sizeOf = (path: string) => stat(path).then((s) => s.size, () => 0);
const offline = () => new EngineError('offline', 'No internet, or it stopped. Connect this computer, then try again. A download carries on from where it stopped.');

/** Signed by us, but still checked: these become a file name and an address. */
function usable(r: Release | null): r is Release {
  return !!r && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(r.version) && /^[0-9a-f]{64}$/.test(r.sha256) && Number.isInteger(r.size) && r.size > 0 && r.size <= BIGGEST && /^https?:\/\//.test(r.url) && typeof r.notes === 'string';
}
