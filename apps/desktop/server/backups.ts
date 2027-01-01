/** Backs the school up each day and after each exam, and brings a backup back. */
import { randomUUID } from 'node:crypto';
import { constants, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { access, rename, rm } from 'node:fs/promises';
import { isAbsolute, join, parse, resolve } from 'node:path';
import { Writable, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { EngineError } from '../../core/src/index.ts';
import { openBackup, readInfo, writeBackup, type BackupInfo } from './backup-file.ts';
import type { Licensing } from './licensing.ts';
import type { School } from './school.ts';

const DAY_MS = 24 * 60 * 60_000;
const KEEP = 30;
const LATE_MS = 7 * DAY_MS;
const NAME = /^Acadmate \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.\d{2}\.acadmate$/;
const TEMPORARY = /^\.?acadmate-[0-9a-f-]{36}\.tmp(-wal|-shm|-journal)?$/;

export class Backups {
  private readonly school: School;
  private readonly licensing: Licensing | null;
  /** Where the school's data is. Copies kept here survive a mistake, but not a dead PC. */
  private readonly home: string;
  private working: Promise<void> | null = null;
  private problem = '';

  constructor(school: School, licensing: Licensing | null, home: string) {
    this.school = school;
    this.licensing = licensing;
    this.home = home;
    // Left behind if the power went in the middle. They hold student records, so not for long.
    for (const folder of [home, this.inside(), this.outside()]) if (folder) this.sweep(folder);
  }

  view() {
    const outside = this.outside();
    const lastOutside = Number(this.school.setting('backedUpOutsideAt') ?? 0) || null;
    return {
      folder: outside,
      sameDrive: outside !== null && parse(outside).root.toLowerCase() === parse(resolve(this.home)).root.toLowerCase(),
      last: Number(this.school.setting('backedUpAt') ?? 0) || null,
      lastOutside,
      late: outside !== null && lastOutside !== null && this.school.now() - lastOutside > LATE_MS,
      working: this.working !== null,
      problem: this.problem,
    };
  }

  /** A USB drive, or a folder on another PC. */
  async chooseFolder(typed: unknown): Promise<void> {
    if (typeof typed !== 'string' || !isAbsolute(typed.trim())) throw new EngineError('bad-folder', 'Choose a folder, such as E:\\Backups.');
    const folder = resolve(typed.trim());
    if (folder === resolve(this.home) || folder === resolve(this.inside())) throw new EngineError('bad-folder', 'Choose a folder on a USB drive or another computer. This one is already used.');
    try {
      mkdirSync(folder, { recursive: true });
      await access(folder, constants.W_OK);
    } catch {
      throw new EngineError('bad-folder', 'Acadmate can’t save there. Check that the drive is plugged in, or choose another folder.');
    }
    this.school.setSetting('backupFolder', folder);
    this.school.setSetting('backedUpOutsideAt', '');
    await this.now();
  }

  /** Called every few minutes. Backs up when a day has passed or an exam has ended since. */
  async check(): Promise<void> {
    if (this.working || !this.key() || this.school.examRunning()) return;
    const wanted = this.outside() ? 'backedUpOutsideAt' : 'backedUpAt';
    const last = Number(this.school.setting(wanted) ?? 0);
    if (this.school.now() - last < DAY_MS && this.school.lastResultAt() <= last) return;
    // With the drive unplugged, the copy on this PC is still made once a day.
    const inside = Number(this.school.setting('backedUpAt') ?? 0);
    const outside = this.outside();
    if (outside && !existsSync(outside) && this.school.now() - inside < DAY_MS && this.school.lastResultAt() <= inside) return;
    await this.now().catch(() => {});
  }

  now(): Promise<void> {
    this.working ??= this.make()
      .then(() => { this.problem = ''; })
      .catch((err) => {
        this.problem = err instanceof EngineError ? err.message : 'The backup could not be made. Check that the drive is plugged in and has space.';
        if (!(err instanceof EngineError)) console.error('backup failed', err);
        throw new EngineError('backup-failed', this.problem);
      })
      .finally(() => { this.working = null; });
    return this.working;
  }

  private async make(): Promise<void> {
    const key = this.key();
    if (!key) throw new EngineError('no-licence', 'Enter your licence key first. It is what locks your backups.');
    if (this.school.examRunning()) throw new EngineError('exam-on', 'Wait until the exam is over, or pause it, then back up.');
    const at = this.school.now();
    const copy = this.temporary(this.home);
    try {
      const info = await this.school.copyTo(copy);
      const details = { ...info, school: this.licensing?.view().school ?? 'School', madeAt: new Date(at).toISOString() };
      // This PC first, so there is one even when the drive has been taken out.
      mkdirSync(this.inside(), { recursive: true });
      await this.save(copy, this.inside(), key, details, at);
      this.school.setSetting('backedUpAt', String(at));
      const outside = this.outside();
      if (!outside) return;
      // Not created here: with the USB drive out, that would make a folder on some other drive.
      if (!existsSync(outside)) throw new EngineError('no-drive', `Backups can't reach ${outside}. Plug the drive in, then press Back up now.`);
      await this.save(copy, outside, key, details, at);
      this.school.setSetting('backedUpOutsideAt', String(at));
    } finally {
      await remove(copy);
    }
  }

  private async save(copy: string, folder: string, key: string, info: BackupInfo, at: number): Promise<void> {
    const temporary = this.temporary(folder);
    try {
      await writeBackup(copy, temporary, key, info);
      // Read back in full. A failing USB drive often says it has saved when it hasn't.
      await openBackup(temporary, new Writable({ write: (_part, _how, next) => next() }), key);
      await rename(temporary, join(folder, nameFor(at)));
    } finally {
      await rm(temporary, { force: true });
    }
    for (const old of list(folder).slice(KEEP)) await rm(join(folder, old), { force: true });
  }

  /**
   * Replaces everything on this PC with a backup. What was here is kept beside it.
   * Returns a message when the licence still needs attention.
   */
  async restore(upload: Readable, licenceKey: string): Promise<string> {
    if (!licenceKey.trim()) throw new EngineError('bad-key', 'Enter the school’s licence key. It opens the backup.');
    if (this.working) throw new EngineError('busy', 'A backup is being made. Try again in a minute.');
    if (this.school.examOn()) throw new EngineError('exam-on', 'Finish the open exam first.');
    const file = this.temporary(this.home);
    const database = this.temporary(this.home);
    let free = () => {};
    this.working = new Promise((done) => { free = () => { this.working = null; done(); }; });
    try {
      await pipeline(upload, createWriteStream(file, { flags: 'wx' }));
      await readInfo(file);
      await openBackup(file, database, licenceKey);
      if (this.school.examOn()) throw new EngineError('exam-on', 'Finish the open exam first.');
      await this.school.replaceWith(database, join(this.home, `replaced-${stamp(this.school.now())}.db`));
      this.problem = '';
    } finally {
      await remove(file);
      await remove(database);
      free();
    }
    if (!this.licensing) return '';
    await this.licensing.attach(this.school);
    if (this.licensing.status() === 'active' || this.licensing.status() === 'grace') {
      if (!this.school.packVersions().size) this.licensing.startUpdate();
      return '';
    }
    try {
      await this.licensing.activate(licenceKey);
      return '';
    } catch (err) {
      return err instanceof EngineError ? err.message : 'Your licence could not be checked. Enter your key on the School page.';
    }
  }

  async finished(): Promise<void> {
    await this.working?.catch(() => {});
  }

  private key = (): string | null => this.school.setting('licenceKey');
  private inside = (): string => join(this.home, 'backups');
  private outside = (): string | null => this.school.setting('backupFolder') || null;
  private temporary = (folder: string): string => join(folder, `acadmate-${randomUUID()}.tmp`);

  private sweep(folder: string): void {
    try {
      for (const name of readdirSync(folder)) if (TEMPORARY.test(name)) rmSync(join(folder, name), { force: true });
    } catch {
      // The drive isn't there.
    }
  }
}

const remove = async (file: string) => {
  for (const end of ['', '-wal', '-shm', '-journal']) await rm(file + end, { force: true });
};

/** In this PC's own time, because a person reads it. */
function stamp(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
}
const nameFor = (at: number) => `Acadmate ${stamp(at)}.acadmate`;

/** Newest first. Only files we named ourselves. */
function list(folder: string): string[] {
  try {
    return readdirSync(folder).filter((n) => NAME.test(n)).sort().reverse();
  } catch {
    return [];
  }
}
