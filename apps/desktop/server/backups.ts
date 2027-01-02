/** Backs the school up each day and after each exam, and brings a backup back. */
import { randomUUID } from 'node:crypto';
import { constants, createWriteStream, readdirSync, rmSync } from 'node:fs';
import { access, mkdir, readdir, rename, rm } from 'node:fs/promises';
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
const SAVED = { inside: 'backedUp', outside: 'backedUpOutside' } as const;

export class Backups {
  private readonly school: School;
  private readonly licensing: Licensing | null;
  /** Where the school's data is. Copies kept here survive a mistake, but not a dead PC. */
  private readonly home: string;
  private working: Promise<void> | null = null;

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
      await mkdir(folder, { recursive: true });
      await access(folder, constants.W_OK);
    } catch {
      throw new EngineError('bad-folder', 'Acadmate can’t save there. Check that the drive is plugged in, or choose another folder.');
    }
    // One under way is for the old folder, and must not count for this one.
    while (this.working) await this.working.catch(() => {});
    this.school.setSetting('backupFolder', folder);
    this.school.setSetting('backedUpOutsideAt', '');
    await this.now();
  }

  /** Called every few minutes. Backs up when a day has passed or an exam has ended since. */
  async check(): Promise<void> {
    if (this.working || !this.key() || this.school.examRunning()) return;
    const due = (['inside', 'outside'] as const).filter((place) => (place === 'inside' || this.outside()) && this.due(place));
    if (due.length) await this.run(due).catch(() => {});
  }

  now(): Promise<void> {
    return this.working ?? this.run(['inside', 'outside']);
  }

  private due(place: Place): boolean {
    const age = this.school.now() - (this.savedAt(place) ?? 0);
    // Less than nothing if the clock was ahead then and has been corrected since.
    return age < 0 || age >= DAY_MS || this.school.setting(`${SAVED[place]}Mark`) !== this.school.examMark();
  }

  private run(places: Place[]): Promise<void> {
    this.working = this.make(places)
      .then(() => { this.problem = ''; })
      .catch((err) => {
        const said = err instanceof EngineError ? err.message : 'The backup could not be made. Check that the drive is plugged in and has space.';
        // Not being able to right now isn't a fault to warn about on every page.
        if (!(err instanceof EngineError && ['exam-on', 'no-licence'].includes(err.code))) this.problem = said;
        if (!(err instanceof EngineError)) console.error('backup failed', err);
        throw new EngineError('backup-failed', said);
      })
      .finally(() => { this.working = null; });
    return this.working;
  }

  private async make(places: Place[]): Promise<void> {
    const key = this.key();
    if (!key) throw new EngineError('no-licence', 'Enter your licence key first. It is what locks your backups.');
    if (this.school.examRunning()) throw new EngineError('exam-on', 'Wait until the exam is over, or pause it, then back up.');
    const at = this.school.now();
    const mark = this.school.examMark();
    const copy = this.temporary(this.home);
    try {
      const info = await this.school.copyTo(copy);
      const details = { ...info, school: this.licensing?.view().school ?? 'School', madeAt: new Date(at).toISOString() };
      // This PC first, so there is one even when the drive has been taken out.
      for (const place of places) {
        const folder = place === 'inside' ? this.inside() : this.outside();
        if (!folder) continue;
        if (place === 'inside') await mkdir(folder, { recursive: true });
        // Not created here: with the USB drive out, that would make a folder on some other drive.
        else if (!(await access(folder).then(() => true, () => false))) throw new EngineError('no-drive', `Backups can't reach ${folder}. Plug the drive in, then press Back up now.`);
        await this.save(copy, folder, key, details, at);
        this.school.setSetting(`${SAVED[place]}At`, String(at));
        this.school.setSetting(`${SAVED[place]}Mark`, mark);
      }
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
      await openBackup(temporary, new Writable({ write: (_part, _how, next) => next() }), key);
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
      // Windows may not let go of one of them. The next start clears it.
      await remove(file).catch(() => {});
      await remove(database).catch(() => {});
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
  private savedAt = (place: Place): number | null => Number(this.school.setting(`${SAVED[place]}At`) ?? 0) || null;

  /** Kept in the database, so a restart doesn't hide it. */
  private get problem(): string {
    return this.school.setting('backupProblem') ?? '';
  }
  private set problem(text: string) {
    if (text !== this.problem) this.school.setSetting('backupProblem', text);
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
