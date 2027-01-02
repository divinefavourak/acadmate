/** Backs the school up each day and after each exam, and brings a backup back. */
import { randomUUID } from 'node:crypto';
import { constants, createWriteStream, readdirSync, rmSync } from 'node:fs';
import { access, mkdir, readdir, realpath, rename, rm } from 'node:fs/promises';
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

/** The copies on this PC, and the ones in the folder the admin chose. Each has its own schedule. */
type Place = 'inside' | 'outside';
const RESTORE = 'restore';
const CLOSE_MS = 10_000;
const SAVED = { inside: 'backedUp', outside: 'backedUpOutside' } as const;

export class Backups {
  private readonly school: School;
  private readonly licensing: Licensing | null;
  /** Where the school's data is. Copies kept here survive a mistake, but not a dead PC. */
  private readonly home: string;
  /** What is being written now, by folder. A drive that hangs must not hold up the copies on this PC. */
  private readonly jobs = new Map<string, Promise<void>>();

  constructor(school: School, licensing: Licensing | null, home: string) {
    this.school = school;
    this.licensing = licensing;
    this.home = home;
    // Left behind if the power went in the middle. They hold student records, so not for long.
    for (const name of readdirSync(home)) if (TEMPORARY.test(name)) rmSync(join(home, name), { force: true });
  }

  view() {
    const outside = this.outside();
    const lastOutside = this.savedAt('outside');
    return {
      folder: outside,
      sameDrive: outside !== null && parse(outside).root.toLowerCase() === parse(resolve(this.home)).root.toLowerCase(),
      last: this.savedAt('inside'),
      lastOutside,
      late: outside !== null && lastOutside !== null && this.school.now() - lastOutside > LATE_MS,
      working: this.jobs.size > 0,
      problem: this.problem('inside') || this.problem('outside'),
    };
  }

  /** A USB drive, or a folder on another PC. */
  async chooseFolder(typed: unknown): Promise<void> {
    if (typeof typed !== 'string' || !isAbsolute(typed.trim())) throw new EngineError('bad-folder', 'Choose a folder, such as E:\\Backups.');
    const folder = resolve(typed.trim());
    let used = false;
    try {
      await mkdir(folder, { recursive: true });
      await access(folder, constants.W_OK);
      // The same place under another name, such as a shortcut to it.
      await mkdir(this.inside(), { recursive: true });
      const real = await realpath(folder);
      used = real === (await realpath(this.inside())) || real === (await realpath(this.home));
    } catch {
      throw new EngineError('bad-folder', 'Acadmate can’t save there. Check that the drive is plugged in, or choose another folder.');
    }
    if (used) throw new EngineError('bad-folder', 'Choose a folder on a USB drive or another computer. This one is already used.');
    this.school.setSetting('backupFolder', folder);
    this.school.setSetting('backedUpOutsideAt', '');
    this.report('outside', '');
    await this.now();
  }

  /** Called every few minutes. Backs up when a day has passed or an exam has ended since. */
  async check(): Promise<void> {
    if (this.jobs.has(RESTORE) || !this.key() || this.school.examRunning()) return;
    for (const place of ['inside', 'outside'] as const) {
      const folder = this.folder(place);
      if (folder && !this.jobs.has(folder) && this.due(place)) await this.run(place, folder).catch(() => {});
    }
  }

  /** A copy on this PC before the app is replaced. Before there is a licence there is no key to lock one with, and no exams yet. */
  async beforeUpdate(): Promise<void> {
    if (!this.key()) return;
    const folder = this.inside();
    await (this.jobs.get(folder) ?? this.run('inside', folder));
  }

  /** This PC first. If that fails the drive still gets its copy, and the other way round. */
  async now(): Promise<void> {
    let failed: unknown = null;
    for (const place of ['inside', 'outside'] as const) {
      const folder = this.folder(place);
      if (folder) await (this.jobs.get(folder) ?? this.run(place, folder)).catch((err) => { failed ??= err; });
    }
    if (failed) throw failed;
  }

  private due(place: Place): boolean {
    const age = this.school.now() - (this.savedAt(place) ?? 0);
    // Less than nothing if the clock was ahead then and has been corrected since.
    return age < 0 || age >= DAY_MS || this.school.setting(`${SAVED[place]}Mark`) !== this.school.examMark();
  }

  private run(place: Place, folder: string): Promise<void> {
    // The admin may have chosen another folder by the time this one is done.
    const report = (text: string) => { if (this.folder(place) === folder) this.report(place, text); };
    const job = this.make(place, folder)
      .then(() => report(''))
      .catch((err) => {
        const said = err instanceof EngineError ? err.message : 'The backup could not be made. Check that the drive is plugged in and has space.';
        if (!(err instanceof EngineError)) console.error('backup failed', err);
        // Not being able to right now isn't a fault to warn about on every page.
        if (!(err instanceof EngineError && ['exam-on', 'no-licence', 'busy'].includes(err.code))) report(said);
        throw new EngineError('backup-failed', said);
      })
      .finally(() => { this.jobs.delete(folder); });
    this.jobs.set(folder, job);
    return job;
  }

  private async make(place: Place, folder: string): Promise<void> {
    const key = this.key();
    if (!key) throw new EngineError('no-licence', 'Enter your licence key first. It is what locks your backups.');
    if (this.jobs.has(RESTORE)) throw new EngineError('busy', 'A backup is being restored. Try again in a minute.');
    if (this.school.examRunning()) throw new EngineError('exam-on', 'Wait until the exam is over, or pause it, then back up.');
    const at = this.school.now();
    const mark = this.school.examMark();
    const copy = this.temporary(this.home);
    try {
      if (place === 'inside') await mkdir(folder, { recursive: true });
      // Not created here: with the USB drive out, that would make a folder on some other drive.
      else if (!(await access(folder).then(() => true, () => false))) throw new EngineError('no-drive', `Backups can't reach ${folder}. Plug the drive in, then press Back up now.`);
      const info = await this.school.copyTo(copy);
      await this.save(copy, folder, key, { ...info, school: this.licensing?.view().school ?? 'School', madeAt: new Date(at).toISOString() }, at);
      if (this.folder(place) !== folder) return;
      this.school.setSetting(`${SAVED[place]}At`, String(at));
      this.school.setSetting(`${SAVED[place]}Mark`, mark);
    } finally {
      await remove(copy);
    }
  }

  private async save(copy: string, folder: string, key: string, info: BackupInfo, at: number): Promise<void> {
    for (const left of await readdir(folder)) if (TEMPORARY.test(left)) await rm(join(folder, left), { force: true });
    const temporary = this.temporary(folder);
    const name = nameFor(at);
    try {
      await writeBackup(copy, temporary, key, info);
      // Read back in full. A failing USB drive often says it has saved when it hasn't.
      await openBackup(temporary, new Writable({ write: (_part, _how, next) => next() }), key).catch((err) => {
        console.error('backup could not be read back', err);
        throw new EngineError('bad-drive', `The backup in ${folder} could not be read back after saving. Check that drive, or use another one.`);
      });
      await rename(temporary, join(folder, name));
    } finally {
      await rm(temporary, { force: true });
    }
    // Names dated later than now came from a clock that was ahead, so they go first.
    const others = (await readdir(folder)).filter((n) => NAME.test(n) && n !== name).sort().reverse();
    const old = [...others.filter((n) => n < name), ...others.filter((n) => n > name)].slice(KEEP - 1);
    for (const n of old) await rm(join(folder, n), { force: true });
  }

  /**
   * Replaces everything on this PC with a backup. What was here is kept beside it.
   * Returns a message when the licence still needs attention.
   */
  async restore(upload: Readable, licenceKey: string): Promise<string> {
    if (!licenceKey.trim()) throw new EngineError('bad-key', 'Enter the school’s licence key. It opens the backup.');
    if (this.jobs.size) throw new EngineError('busy', 'A backup is being made. Try again in a minute.');
    if (this.school.examOn()) throw new EngineError('exam-on', 'Finish the open exam first.');
    const file = this.temporary(this.home);
    const database = this.temporary(this.home);
    let free = () => {};
    this.jobs.set(RESTORE, new Promise((done) => { free = () => { this.jobs.delete(RESTORE); done(); }; }));
    try {
      await pipeline(upload, createWriteStream(file, { flags: 'wx' }));
      await readInfo(file);
      await openBackup(file, database, licenceKey);
      if (this.school.examOn()) throw new EngineError('exam-on', 'Finish the open exam first.');
      await this.school.replaceWith(database, join(this.home, `replaced-${stamp(this.school.now())}.db`));
      this.report('inside', '');
      this.report('outside', '');
    } finally {
      // Windows may not let go of one of them. The next start clears it.
      await remove(file).catch(() => {});
      await remove(database).catch(() => {});
      free();
    }
    if (!this.licensing) return '';
    await this.licensing.attach(this.school);
    // The data is already back, so a problem from here on is something to mention, not a failure.
    try {
      if (this.licensing.status() !== 'active' && this.licensing.status() !== 'grace') await this.licensing.activate(licenceKey);
      else if (!this.school.packVersions().size) this.licensing.startUpdate();
      return '';
    } catch (err) {
      return err instanceof EngineError ? err.message : 'Your licence could not be checked. Enter your key on the School page.';
    }
  }

  async finished(): Promise<void> {
    // Not for ever: a network folder that has gone away can hang.
    let timer: NodeJS.Timeout | undefined;
    const enough = new Promise((done) => { timer = setTimeout(done, CLOSE_MS); });
    await Promise.race([Promise.allSettled(this.jobs.values()), enough]);
    clearTimeout(timer);
  }

  private key = (): string | null => this.school.setting('licenceKey');
  private inside = (): string => join(this.home, 'backups');
  private outside = (): string | null => this.school.setting('backupFolder') || null;
  private temporary = (folder: string): string => join(folder, `acadmate-${randomUUID()}.tmp`);
  private savedAt = (place: Place): number | null => Number(this.school.setting(`${SAVED[place]}At`) ?? 0) || null;

  private folder = (place: Place): string | null => (place === 'inside' ? this.inside() : this.outside());

  /** Kept in the database, so a restart doesn't hide it. */
  private problem = (place: Place): string => this.school.setting(`${SAVED[place]}Problem`) ?? '';
  private report(place: Place, text: string): void {
    if (text !== this.problem(place)) this.school.setSetting(`${SAVED[place]}Problem`, text);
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
