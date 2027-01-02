/** Everything the main PC does. The routes in http.ts only call this. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, renameSync } from 'node:fs';
import { backup } from 'node:sqlite';
import {
  EngineError, belongsTo, drawMixed, drawMock, forStudent, latestTime, mark, openPack, orderFor, room as rooms,
  type PackContents, type PackQuestion, type QuestionMeta, type Result,
} from '../../core/src/index.ts';
import { openDb, transact, type Db } from './db.ts';
import * as reports from './reports.ts';
import * as sets from './question-sets.ts';
import { Attempts, checkSecret, hashSecret, newPin, PIN_COST } from './secrets.ts';

/** A PC counts as connected for this long after it was last heard from. */
const CONNECTED_MS = 30_000;
const SAVE_ALIVE_MS = 5_000;
const RESTORED = 'A backup was just restored, so that was not saved. Sign in and try again.';
const SESSION_MS = 12 * 60 * 60_000;

export interface Session {
  kind: 'staff' | 'student';
  id: string;
  name: string;
  role: 'admin' | 'teacher' | null;
  pcId: string;
  /** Where the request came from on the network. The PC can't choose this. */
  address: string;
  seenAt: number;
}

export type Pc = Pick<Session, 'pcId' | 'address'>;

/** A question as it was when the exam was made, so a later pack can't change a paper. */
interface ExamQuestion extends PackQuestion {
  subject: { id: string; name: string };
  topic: { id: string; name: string } | null;
}

interface Exam {
  id: string;
  title: string;
  shuffle: boolean;
  showResults: 'at-once' | 'when-released';
  released: boolean;
  questions: ExamQuestion[];
  byId: Map<string, ExamQuestion>;
  images: PackContents['images'];
  room: rooms.Room;
}

export type PaperPlan =
  | { kind: 'mock'; subjectIds: string[] }
  | { kind: 'mixed'; exam: 'JAMB' | 'WAEC' | 'NECO'; parts: { subjectId: string; weight: number }[]; count: number };

export interface SchoolOptions {
  file: string;
  /** PCs the licence allows. */
  computers: () => number;
  /** Whether the licence lets new exams start. */
  licensed?: () => boolean;
  /** For tests. */
  clock?: () => number;
}

const fail = (code: string, message: string) => new EngineError(code, message);

export class School {
  private db: Db;
  private readonly packs = new Map<string, PackContents>();
  private readonly exams = new Map<string, Exam>();
  private readonly sessions = new Map<string, Session>();
  private attempts = new Attempts();
  private readonly options: SchoolOptions;
  private readonly clock: () => number;
  private readonly pcClock: () => number;
  /** Added to the clock once the real time is known. */
  private shift = 0;
  private aliveSavedAt = 0;
  /** Goes up when a backup replaces the database. */
  private generation = 0;
  private settingUp = false;

  private constructor(options: SchoolOptions) {
    this.options = options;
    this.db = openDb(options.file);
    // Starts at the Windows time, or the last time we saw if Windows has gone back (a flat
    // battery resets it), then counts on by itself. Changing the clock can't touch an exam.
    this.pcClock = options.clock ?? Date.now;
    const aliveAt = Number(this.setting('aliveAt') ?? 0);
    // A Windows clock known to run ahead. Once someone corrects it, taking this off
    // would land in the past, so it is no longer used.
    const ahead = Number(this.setting('clockAhead') ?? 0);
    const source = this.pcClock() - ahead >= aliveAt - 60_000 ? () => this.pcClock() - ahead : this.pcClock;
    const base = latestTime(source(), aliveAt);
    const from = performance.now();
    this.clock = options.clock ? () => Math.max(base, source()) : () => Math.round(base + performance.now() - from);
  }

  static async open(options: SchoolOptions): Promise<School> {
    const school = new School(options);
    try {
      await school.loadPacks();
      school.loadExams();
    } catch (err) {
      school.close();
      throw err;
    }
    return school;
  }

  close(): void {
    this.db.close();
  }

  private async loadPacks(): Promise<void> {
    for (const row of this.db.prepare('SELECT data, key FROM packs').all() as { data: Uint8Array; key: Uint8Array }[]) {
      this.keepPack(await openPack(new Uint8Array(row.data), new Uint8Array(row.key)));
    }
  }

  // ─── Backups ───────────────────────────────────────────────────────────────

  /** Everything except the question packs, which can be downloaded again. */
  async copyTo(file: string): Promise<{ students: number; exams: number }> {
    await backup(this.db, file);
    const copy = openDb(file);
    try {
      copy.exec('DELETE FROM packs; PRAGMA journal_mode = DELETE; VACUUM;');
      const count = (table: string) => (copy.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
      return { students: count('students'), exams: count('exams') };
    } finally {
      copy.close();
    }
  }

  /** Swaps in a restored database. The one in use moves to `aside`. Everyone signs in again. */
  async replaceWith(file: string, aside: string): Promise<void> {
    const next = openDb(file);
    try {
      const { quick_check: state } = next.prepare('PRAGMA quick_check').get() as { quick_check: string };
      if (state !== 'ok' || !next.prepare("SELECT 1 FROM staff WHERE role = 'admin'").get()) throw fail('bad-backup', 'This backup is damaged. Choose another one.');
      // This PC's own licence, questions and clock are newer than the backup's.
      const set = next.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value');
      const keep = (this.setting('licence') ? ['licence', 'licenceKey', 'licenceStopped', 'updatedAt'] : []).concat('clockAhead');
      for (const name of keep) set.run(name, this.setting(name) ?? '');
      set.run('aliveAt', String(this.now()));
      // A new PC's drives have other letters, so the folder is chosen again there.
      for (const name of ['backupFolder', 'backedUpAt', 'backedUpOutsideAt', 'backedUpMark', 'backedUpOutsideMark', 'backedUpProblem', 'backedUpOutsideProblem']) set.run(name, this.setting(name) ?? '');
      const add = next.prepare('INSERT OR REPLACE INTO packs VALUES (?, ?, ?, ?)');
      for (const p of this.db.prepare('SELECT subjectId, version, data, key FROM packs').iterate() as Iterable<Record<string, any>>) add.run(p.subjectId, p.version, p.data, p.key);
      next.exec('PRAGMA journal_mode = DELETE');
    } finally {
      next.close();
    }
    // Nothing may run between closing the old one and opening the new one, so no awaits here.
    const { file: current } = this.options;
    this.db.close();
    try {
      // Copied, not moved, so there is a school.db at every moment, even if the power goes.
      copyFileSync(current, aside);
      renameSync(file, current);
    } finally {
      this.db = openDb(current);
    }
    this.generation++;
    this.sessions.clear();
    this.exams.clear();
    this.loadExams();
  }

  /** Takes a moment. If a backup is restored meanwhile, what was being saved belongs to the old data. */
  private async hash(secret: string, cost?: number): Promise<string> {
    const before = this.generation;
    const hashed = await hashSecret(secret, cost);
    if (before !== this.generation) throw fail('restored', RESTORED);
    return hashed;
  }

  /** A few at a time: hashing is slow on purpose, and sign-ins need their turn. */
  private async withPins<T>(people: T[]) {
    const out: (T & { id: string; pin: string; secret: string })[] = [];
    for (let i = 0; i < people.length; i += 3) {
      out.push(...(await Promise.all(people.slice(i, i + 3).map(async (p) => { const pin = newPin(); return { ...p, id: randomUUID(), pin, secret: await this.hash(pin, PIN_COST) }; }))));
    }
    return out;
  }

  /** Changes each time an exam ends or its results change. Not a time, because clocks get corrected. */
  examMark(): string {
    return this.setting('examMark') ?? '';
  }
  private examChanged(): void {
    this.setSetting('examMark', randomUUID());
  }

  examRunning(): boolean {
    return [...this.exams.values()].some((e) => e.room.phase === 'running');
  }

  now(): number {
    return this.clock() + this.shift;
  }

  /** An exam students are in, or may sign in to. */
  examOn(): boolean {
    return [...this.exams.values()].some((e) => ['signin', 'running', 'paused'].includes(e.room.phase));
  }

  /** Corrects the clock from a time we signed. Never during an exam. */
  trustTime(real: number): void {
    const wrongBy = real - this.now();
    if (this.examOn() || !Number.isFinite(wrongBy) || Math.abs(wrongBy) < 60_000) return;
    this.shift += wrongBy;
    for (const s of this.sessions.values()) s.seenAt += wrongBy;
    this.attempts = new Attempts();
    this.setSetting('aliveAt', String(this.now()));
    this.setSetting('clockAhead', String(Math.max(0, Math.round(this.pcClock() - real))));
    this.aliveSavedAt = this.now();
  }

  // ─── Question packs ────────────────────────────────────────────────────────

  async addPack(version: number, data: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>): Promise<void> {
    const pack = await openPack(data, key);
    this.db
      .prepare('INSERT INTO packs VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET version = excluded.version, data = excluded.data, key = excluded.key')
      .run(pack.subject.id, version, data, key);
    this.keepPack(pack);
  }

  // Packs stay encrypted on the disk and are only open in memory.
  private keepPack(pack: PackContents): void {
    this.packs.set(pack.subject.id, pack);
  }

  packVersions(): Map<string, number> {
    return new Map((this.db.prepare('SELECT subjectId, version FROM packs').all() as { subjectId: string; version: number }[]).map((p) => [p.subjectId, p.version]));
  }

  /** With how many questions each exam has. */
  subjects() {
    return [...this.packs.values()].map((p) => ({
      ...p.subject,
      questions: p.questions.length,
      counts: Object.fromEntries((['JAMB', 'WAEC', 'NECO'] as const).map((exam) => [exam, p.questions.filter((q) => belongsTo(exam, q)).length])),
    }));
  }

  // ─── Staff ─────────────────────────────────────────────────────────────────

  needsSetup(): boolean {
    return !this.db.prepare('SELECT 1 FROM staff LIMIT 1').get();
  }

  /** The first admin. Only once; http.ts also limits it to the main PC itself. */
  async setUp(input: { username: string; name: string; password: string }): Promise<void> {
    if (this.settingUp || !this.needsSetup()) throw fail('done', 'This school is already set up.');
    this.settingUp = true;
    try {
      await this.addStaff({ ...input, role: 'admin' });
    } finally {
      this.settingUp = false;
    }
  }

  async addStaff(input: { username: string; name: string; password: string; role: 'admin' | 'teacher' }): Promise<void> {
    const username = text(input.username, 'username', 60);
    const name = text(input.name, 'name', 120);
    if (input.role !== 'admin' && input.role !== 'teacher') throw fail('bad-role', 'Choose admin or teacher.');
    if (typeof input.password !== 'string' || input.password.length < 8) throw fail('weak-password', 'Use a password of at least 8 characters.');
    const secret = await this.hash(input.password);
    unique('That username is taken.', () =>
      this.db.prepare('INSERT INTO staff VALUES (?, ?, ?, ?, ?)').run(randomUUID(), username, name, input.role, secret),
    );
  }

  staffList() {
    return this.db.prepare('SELECT id, name, username, role FROM staff ORDER BY role, name').all();
  }

  async staffSignIn(username: string, password: string, pc: Pc): Promise<{ token: string; name: string; role: string }> {
    const row = this.db.prepare('SELECT id, name, role, secret FROM staff WHERE username = ?').get(String(username).trim()) as
      | { id: string; name: string; role: 'admin' | 'teacher'; secret: string }
      | undefined;
    await this.check(`staff:${String(username).trim().toLowerCase()}`, String(password), row?.secret, 'Wrong username or password.');
    const token = this.newSession({ kind: 'staff', id: row!.id, name: row!.name, role: row!.role, ...pc });
    return { token, name: row!.name, role: row!.role };
  }

  // ─── Classes and students ──────────────────────────────────────────────────

  addClass(name: string): string {
    const id = randomUUID();
    unique('There is already a class with that name.', () =>
      this.db.prepare('INSERT INTO classes VALUES (?, ?)').run(id, text(name, 'class name', 60)),
    );
    return id;
  }

  classes() {
    return this.db
      .prepare('SELECT c.id, c.name, count(s.id) AS students FROM classes c LEFT JOIN students s ON s.classId = c.id GROUP BY c.id ORDER BY c.name')
      .all();
  }

  studentsIn(classId: string) {
    return this.db.prepare('SELECT id, admissionNo, name FROM students WHERE classId = ? ORDER BY name').all(classId);
  }

  /** All or none. The PINs are returned once, for printing; only a hash is kept. */
  async addStudents(classId: string, list: { admissionNo: string; name: string }[]) {
    if (!Array.isArray(list) || !list.length || list.length > 2000) throw fail('bad-list', 'Add between 1 and 2,000 students at a time.');
    if (!this.db.prepare('SELECT 1 FROM classes WHERE id = ?').get(String(classId))) throw fail('no-class', 'Choose a class.');
    const rows = await this.withPins(list.map((s) => ({ admissionNo: text(s?.admissionNo, 'admission number', 40), name: text(s?.name, 'name', 120) })));
    const insert = this.db.prepare('INSERT INTO students VALUES (?, ?, ?, ?, ?)');
    transact(this.db, () => {
      for (const r of rows) {
        unique(`Admission number ${r.admissionNo} is already used.`, () => insert.run(r.id, r.admissionNo, r.name, classId, r.secret));
      }
    });
    return rows.map(({ id, admissionNo, name, pin }) => ({ id, admissionNo, name, pin }));
  }

  /**
   * A list for the whole school. New students are added. Ones already here get the name
   * and class on the list and keep their PIN, which is how a school moves everyone up
   * each year. Nobody is removed. With `check`, only says what would happen.
   */
  async importStudents(list: { admissionNo: string; name: string; className: string }[], check: boolean) {
    if (!Array.isArray(list) || !list.length || list.length > 5000) throw fail('bad-list', 'Import between 1 and 5,000 students at a time.');
    const tidy = list.map((s) => ({ admissionNo: text(s?.admissionNo, 'admission number', 40), name: text(s?.name, 'name', 120), className: text(s?.className, 'class', 60) }));
    if (new Set(tidy.map((s) => lower(s.admissionNo))).size < tidy.length) throw fail('bad-list', 'An admission number is on the list twice.');
    const sort = () => {
      const classes = new Map((this.db.prepare('SELECT id, name FROM classes').all() as { id: string; name: string }[]).map((c) => [lower(c.name), c.id]));
      const here = new Map((this.db.prepare('SELECT id, admissionNo, name, classId FROM students').all() as { id: string; admissionNo: string; name: string; classId: string }[]).map((s) => [lower(s.admissionNo), s]));
      const known = tidy.flatMap((s) => { const was = here.get(lower(s.admissionNo)); return was ? [{ ...s, was }] : []; });
      return {
        classes,
        added: tidy.filter((s) => !here.has(lower(s.admissionNo))),
        changed: known.filter((s) => s.was.name !== s.name || s.was.classId !== classes.get(lower(s.className))),
        newClasses: tidy.map((s) => s.className).filter((name, i, all) => !classes.has(lower(name)) && all.findIndex((n) => lower(n) === lower(name)) === i),
      };
    };
    const first = sort();
    const counts = { added: first.added.length, changed: first.changed.length, same: tidy.length - first.added.length - first.changed.length, newClasses: first.newClasses };
    if (check) return { ...counts, slips: [] };
    const before = this.generation;
    const rows = await this.withPins(first.added);
    // With nobody new there are no PINs to make, so nothing above has looked.
    if (before !== this.generation) throw fail('restored', RESTORED);
    transact(this.db, () => {
      // Again, as someone may have changed the lists while the PINs were made.
      const { classes, changed, newClasses } = sort();
      for (const name of newClasses) {
        const id = randomUUID();
        this.db.prepare('INSERT INTO classes VALUES (?, ?)').run(id, name);
        classes.set(lower(name), id);
      }
      const insert = this.db.prepare('INSERT INTO students VALUES (?, ?, ?, ?, ?)');
      for (const r of rows) unique(`Admission number ${r.admissionNo} was just added by someone else. Try again.`, () => insert.run(r.id, r.admissionNo, r.name, classes.get(lower(r.className))!, r.secret));
      const update = this.db.prepare('UPDATE students SET name = ?, classId = ? WHERE id = ?');
      for (const s of changed) update.run(s.name, classes.get(lower(s.className))!, s.was.id);
    });
    // With the class as the school spells it.
    const spelt = new Map((this.classes() as { name: string }[]).map((c) => [lower(c.name), c.name]));
    return { ...counts, slips: rows.map(({ admissionNo, name, className, pin }) => ({ admissionNo, name, class: spelt.get(lower(className))!, pin })) };
  }

  async newPinFor(studentId: string): Promise<string> {
    const pin = newPin();
    const secret = await this.hash(pin, PIN_COST);
    const changed = this.db.prepare('UPDATE students SET secret = ? WHERE id = ?').run(secret, studentId).changes;
    if (!changed) throw fail('no-student', 'That student was not found.');
    return pin;
  }

  async studentSignIn(admissionNo: string, pin: string, pc: Pc): Promise<{ token: string; name: string }> {
    const row = this.db.prepare('SELECT id, name, secret FROM students WHERE admissionNo = ?').get(String(admissionNo).trim()) as
      | { id: string; name: string; secret: string }
      | undefined;
    await this.check(`student:${String(admissionNo).trim().toLowerCase()}`, String(pin).trim(), row?.secret, 'Wrong admission number or PIN.');
    this.allowSeat(row!.id, pc.address);
    return { token: this.newSession({ kind: 'student', id: row!.id, name: row!.name, role: null, ...pc }), name: row!.name };
  }

  private async check(who: string, typed: string, stored: string | undefined, message: string): Promise<void> {
    // Names that don't exist have nothing to guess, so they aren't counted or kept.
    if (!stored) throw fail('wrong', message);
    if (this.attempts.blocked(who, this.now())) throw fail('slow-down', 'Too many wrong tries. Wait one minute and try again.');
    this.attempts.add(who, this.now());
    const before = this.generation;
    if (!(await checkSecret(typed, stored))) throw fail('wrong', message);
    if (before !== this.generation) throw fail('wrong', 'A backup was just restored. Sign in again.');
    this.attempts.clear(who);
  }

  // ─── Sessions ──────────────────────────────────────────────────────────────

  private newSession(session: Omit<Session, 'seenAt'>): string {
    const token = randomBytes(24).toString('base64url');
    this.sessions.set(hash(token), { ...session, seenAt: this.now() });
    return token;
  }

  /** Who is asking. Also marks their PC as connected. */
  session(token: string): Session | null {
    const session = this.sessions.get(hash(token));
    if (!session) return null;
    if (this.now() - session.seenAt > SESSION_MS) {
      this.sessions.delete(hash(token));
      return null;
    }
    session.seenAt = this.now();
    return session;
  }

  signOut(token: string): void {
    this.sessions.delete(hash(token));
  }

  private connected(by: 'pcId' | 'address'): Set<string> {
    const since = this.now() - CONNECTED_MS;
    return new Set([...this.sessions.values()].filter((s) => s.kind === 'student' && s.seenAt > since).map((s) => s[by]));
  }

  private allowSeat(studentId: string, address: string): void {
    const who = { studentId, address };
    const connected = this.connected('address');
    const limit = this.options.computers();
    if (!limit) throw fail('not-ready', 'This school is not set up yet. Tell your teacher.');
    if (rooms.seatAllowed(who, connected, limit, null)) return;
    if ([...this.exams.values()].some((e) => rooms.seatAllowed(who, connected, limit, e.room))) return;
    throw fail('too-many-pcs', `Your school's licence covers ${limit} computers, and they are all in use.`);
  }

  // ─── Making exams ──────────────────────────────────────────────────────────

  createExam(
    by: Session,
    input: { title: string; classIds: string[]; minutes?: number; plan: PaperPlan | sets.OwnPlan; shuffle: boolean; showResults: 'at-once' | 'when-released' },
  ): string {
    const title = text(input.title, 'title', 120);
    const classIds = [...new Set(input.classIds ?? [])];
    const known = this.db.prepare('SELECT 1 FROM classes WHERE id = ?');
    if (!classIds.length || !classIds.every((id) => known.get(String(id)))) throw fail('no-class', 'Choose at least one class.');
    if (input.showResults !== 'at-once' && input.showResults !== 'when-released') throw fail('bad-choice', 'Choose when students see their results.');

    const own = input.plan?.kind === 'own' ? sets.paperFrom(this.db, by, input.plan) : null;
    const paper = own ?? this.draw(input.plan as PaperPlan);
    const minutes = input.minutes ?? paper.minutes;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) throw fail('bad-length', 'The exam must last between 1 and 600 minutes.');
    const { questions, images } = 'questionIds' in paper ? this.snapshot(paper.questionIds) : paper;

    const id = randomUUID();
    transact(this.db, () => {
      this.db
        .prepare('INSERT INTO exams (id, title, minutes, shuffle, showResults, createdBy, createdAt, paper) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, title, minutes, input.shuffle ? 1 : 0, input.showResults, by.id, this.now(), JSON.stringify({ questions, images }));
      const link = this.db.prepare('INSERT INTO examClasses VALUES (?, ?)');
      for (const classId of classIds) link.run(id, classId);
    });
    this.loadExams(id);
    return id;
  }

  // ─── Teachers' own questions ───────────────────────────────────────────────

  questionSets = (by: Session) => sets.listSets(this.db, by);
  questionSet = (by: Session, id: string) => sets.readSet(this.db, by, id);
  ownPicture = (by: Session, id: string) => sets.pictureOf(this.db, by, id);
  addQuestionSet = (by: Session, input: { title: string; subject: string }) => sets.addSet(this.db, by, input, this.now());
  renameQuestionSet = (by: Session, id: string, input: { title: string; subject: string }) => sets.renameSet(this.db, by, id, input);
  removeQuestionSet = (by: Session, id: string) => sets.removeSet(this.db, by, id);
  addOwnQuestions = (by: Session, setId: string, list: sets.OwnQuestion[]) => sets.addQuestions(this.db, by, setId, list);
  changeOwnQuestion = (by: Session, id: string, q: sets.OwnQuestion) => sets.changeQuestion(this.db, by, id, q);
  removeOwnQuestion = (by: Session, id: string) => sets.removeQuestion(this.db, by, id);

  private draw(plan: PaperPlan) {
    if (plan?.kind === 'mock') {
      const english = [...this.packs.values()].find((p) => p.subject.code === 'ENG');
      if (!english) throw fail('no-english', 'Download Use of English first.');
      const withQuestions = new Set(english.questions.map((q) => q.proseTextId));
      const novel = english.prose.filter((p) => withQuestions.has(p.id)).sort((a, b) => (b.year ?? 0) - (a.year ?? 0))[0];
      return drawMock({ englishId: english.subject.id, subjectIds: plan.subjectIds ?? [], proseTextId: novel?.id }, this.bank());
    }
    if (plan?.kind === 'mixed') {
      const parts = plan.parts ?? [];
      const good = parts.length > 0 && parts.every((p) => this.packs.has(p.subjectId) && Number.isInteger(p.weight) && p.weight >= 1 && p.weight <= 100) && new Set(parts.map((p) => p.subjectId)).size === parts.length;
      if (!good || !['JAMB', 'WAEC', 'NECO'].includes(plan.exam)) throw fail('bad-plan', 'Choose the exam and its subjects.');
      if (!Number.isInteger(plan.count) || plan.count < 1 || plan.count > 300) throw fail('bad-count', 'Choose between 1 and 300 questions.');
      return drawMixed(plan, this.bank());
    }
    throw fail('bad-plan', 'Choose what goes in the exam.');
  }

  private bank(): QuestionMeta[] {
    return [...this.packs.values()].flatMap((p) => p.questions.map((q) => ({ ...q, subjectId: p.subject.id })));
  }

  private snapshot(ids: string[]) {
    const wanted = new Map<string, ExamQuestion>();
    const images: PackContents['images'] = {};
    const need = new Set(ids);
    for (const pack of this.packs.values()) {
      for (const q of pack.questions) {
        if (!need.has(q.id)) continue;
        const topic = pack.topics.find((t) => t.id === q.topicId) ?? null;
        wanted.set(q.id, { ...q, subject: { id: pack.subject.id, name: pack.subject.name }, topic });
        if (q.image && pack.images[q.image]) images[q.image] = pack.images[q.image];
      }
    }
    return { questions: ids.map((id) => wanted.get(id)!), images };
  }

  private loadExams(onlyId?: string): void {
    const rows = this.db.prepare('SELECT * FROM exams WHERE ?1 IS NULL OR id = ?1').all(onlyId ?? null) as Record<string, any>[];
    for (const row of rows) {
      const { questions, images } = JSON.parse(row.paper) as Pick<Exam, 'questions' | 'images'>;
      const saved = row.room ? (JSON.parse(row.room) as rooms.Room) : rooms.newRoom({ examId: row.id, minutes: row.minutes, expected: [] }, this.now());
      const exam: Exam = {
        id: row.id, title: row.title, shuffle: !!row.shuffle, showResults: row.showResults, released: !!row.released,
        questions, images, byId: new Map(questions.map((q) => [q.id, q])), room: saved,
      };
      this.exams.set(exam.id, exam);
      const room = rooms.recover(saved, this.now());
      if (room !== saved) this.keep(exam, room);
    }
  }

  // ─── Running an exam ───────────────────────────────────────────────────────

  private exam(id: string): Exam {
    const exam = this.exams.get(id);
    if (!exam) throw fail('no-exam', 'That exam was not found.');
    return exam;
  }

  /** Saves the room and marks every script that was just handed in, together or not at all. */
  private keep(exam: Exam, room: rooms.Room): void {
    const done = Object.values(room.seats).filter((s) => s.submittedAt !== null && exam.room.seats[s.studentId]?.submittedAt == null);
    transact(this.db, () => {
      this.db.prepare('UPDATE exams SET room = ? WHERE id = ?').run(JSON.stringify(room), exam.id);
      const insert = this.db.prepare('INSERT OR REPLACE INTO results VALUES (?, ?, ?, ?, ?, ?)');
      for (const seat of done) {
        const result = mark(exam.questions, this.answersOf(exam.id, seat.studentId).answers);
        insert.run(exam.id, seat.studentId, seat.submittedAt, seat.submittedBy, result.score, JSON.stringify(result));
      }
      if (room.phase === 'ended' && exam.room.phase !== 'ended') this.examChanged();
    });
    exam.room = room;
  }

  private answersOf(examId: string, studentId: string) {
    const rows = this.db.prepare('SELECT questionId, optionId, rev FROM answers WHERE examId = ? AND studentId = ?').all(examId, studentId) as
      { questionId: string; optionId: string | null; rev: number }[];
    return { answers: Object.fromEntries(rows.map((r) => [r.questionId, r.optionId])), rev: Math.max(0, ...rows.map((r) => r.rev)) };
  }

  openSignIn(examId: string): void {
    this.needLicence();
    const exam = this.exam(examId);
    const expected = (this.db.prepare('SELECT s.id FROM students s JOIN examClasses e ON e.classId = s.classId WHERE e.examId = ?').all(examId) as { id: string }[]).map((r) => r.id);
    if (!expected.length) throw fail('no-students', 'These classes have no students yet.');
    this.keep(exam, rooms.openSignIn({ ...exam.room, expected }, this.now()));
  }

  start(examId: string): void {
    this.needLicence();
    this.change(examId, (room, now) => rooms.start(room, now));
  }

  pause = (examId: string) => this.change(examId, rooms.pause);
  resume = (examId: string) => this.change(examId, rooms.resume);
  end = (examId: string) => this.change(examId, rooms.endNow);
  admit = (examId: string, studentId: string) => this.change(examId, (room) => rooms.admit(room, studentId));
  addTime = (examId: string, minutes: number, studentId?: string) => this.change(examId, (room) => rooms.addTime(room, minutes, studentId));
  submitFor = (examId: string, studentId: string) => this.change(examId, (room, now) => rooms.submit(room, studentId, 'admin', now));

  /** To the PC where the student last signed in. */
  move(examId: string, studentId: string): void {
    const latest = [...this.sessions.values()].filter((s) => s.kind === 'student' && s.id === studentId).sort((a, b) => b.seenAt - a.seenAt)
      .find((s) => s.pcId !== this.exam(examId).room.seats[studentId]?.pcId);
    if (!latest) throw fail('sign-in-first', 'Ask the student to sign in on the new computer first.');
    this.change(examId, (room) => rooms.moveTo(room, studentId, latest.pcId, this.now()));
  }

  private change(examId: string, step: (room: rooms.Room, now: number) => rooms.Room): void {
    const exam = this.exam(examId);
    this.keep(exam, step(exam.room, this.now()));
  }

  private needLicence(): void {
    if (this.options.licensed && !this.options.licensed()) throw fail('licence', "Your school needs a running licence to start exams. See the School page.");
  }

  release(examId: string): void {
    const exam = this.exam(examId);
    if (exam.room.phase !== 'ended') throw fail('wrong-phase', 'Wait until the exam is over.');
    transact(this.db, () => {
      this.db.prepare('UPDATE exams SET released = 1 WHERE id = ?').run(examId);
      this.examChanged();
    });
    exam.released = true;
  }

  /** Once a second. */
  tick(): void {
    const now = this.now();
    const save = now - this.aliveSavedAt >= SAVE_ALIVE_MS;
    for (const exam of this.exams.values()) {
      if (exam.room.phase !== 'running') continue;
      const room = rooms.tick(exam.room, now);
      const handedIn = room.phase === 'ended' || Object.values(room.seats).some((s) => s.submittedAt !== exam.room.seats[s.studentId].submittedAt);
      if (handedIn || save) this.keep(exam, room);
      else exam.room = room;
    }
    if (save) {
      this.setSetting('aliveAt', String(now));
      this.aliveSavedAt = now;
      // PCs that were switched off without signing out.
      for (const [key, s] of this.sessions) if (now - s.seenAt > SESSION_MS) this.sessions.delete(key);
    }
  }

  /** The admin's live view. */
  live(examId: string) {
    const exam = this.exam(examId);
    const now = this.now();
    // By who was expected, not by class: an import may move students up while the exam is open.
    const people = new Map((this.db.prepare('SELECT id, name, admissionNo FROM students WHERE id IN (SELECT value FROM json_each(?))').all(JSON.stringify(exam.room.expected)) as
      { id: string; name: string; admissionNo: string }[]).map((s) => [s.id, s]));
    const counts = new Map((this.db.prepare('SELECT studentId, count(optionId) AS n FROM answers WHERE examId = ? GROUP BY studentId').all(examId) as { studentId: string; n: number }[]).map((r) => [r.studentId, r.n]));
    const connected = this.connected('pcId');
    const { phase, endsAt, pausedAt } = exam.room;
    return {
      ...this.summary(exam),
      /** For the room as a whole, before anyone's own extra time. */
      timeLeft: endsAt === null || phase === 'ended' ? null : Math.max(0, endsAt - (pausedAt ?? now)),
      students: exam.room.expected.map((id) => {
        const seat = exam.room.seats[id];
        const person = people.get(id);
        return {
          id, name: person?.name ?? 'Removed student', admissionNo: person?.admissionNo ?? '',
          status: !seat ? 'missing' : seat.submittedAt !== null ? 'submitted' : seat.waiting ? 'waiting' : exam.room.phase === 'signin' ? 'ready' : 'writing',
          connected: !!seat && connected.has(seat.pcId), answered: counts.get(id) ?? 0, timeLeft: rooms.timeLeft(exam.room, id, now),
        };
      }),
    };
  }

  examList() {
    return [...this.exams.values()].map((e) => this.summary(e));
  }

  private summary(e: Exam) {
    return { id: e.id, title: e.title, phase: e.room.phase, questions: e.questions.length, minutes: e.room.durationMs / 60_000, released: e.released, showResults: e.showResults };
  }

  results(examId: string) {
    this.exam(examId);
    const rows = this.db
      .prepare(`SELECT s.id, s.name, s.admissionNo, c.name AS class, r.score, r.submittedAt, r.submittedBy, r.detail, l.answers AS late, l.arrivedAt, l.status AS lateStatus
        FROM results r JOIN students s ON s.id = r.studentId JOIN classes c ON c.id = s.classId
        LEFT JOIN lateAnswers l ON l.examId = r.examId AND l.studentId = r.studentId
        WHERE r.examId = ? ORDER BY r.score DESC, s.name`)
      .all(examId) as Record<string, any>[];
    return rows.map(({ late, arrivedAt, lateStatus, submittedAt, ...r }) => ({
      ...r,
      detail: JSON.parse(r.detail) as Result,
      /** Answers that came after the script was handed in, and how long after. */
      late: late ? { count: Object.keys(JSON.parse(late)).length, afterMs: arrivedAt - submittedAt, status: lateStatus as string } : null,
    }));
  }

  private ended = () => [...this.exams.values()].filter((e) => e.room.phase === 'ended').map((e) => e.id);
  classReport = (classId: string) => reports.classReport(this.db, classId, this.ended());
  studentReport = (studentId: string) => reports.studentReport(this.db, studentId, this.ended());
  questionReport(examId: string) {
    const exam = this.exam(examId);
    if (exam.room.phase !== 'ended') throw fail('wrong-phase', 'Wait until the exam is over.');
    return reports.questionReport(this.db, examId, exam.questions);
  }
  examPicture(examId: string, questionId: string) {
    if (this.exam(examId).room.phase !== 'ended') throw fail('wrong-phase', 'Wait until the exam is over.');
    return this.picture(examId, questionId);
  }
  private picture(examId: string, questionId: string) {
    const { byId, images } = this.exam(examId);
    const image = byId.get(questionId)?.image;
    return image && Object.hasOwn(images, image) ? images[image] : null;
  }

  // ─── A student's side ──────────────────────────────────────────────────────

  /** Exams this student can go into now, or has sat. */
  examsFor(student: Session) {
    return [...this.exams.values()]
      .filter((e) => e.room.phase !== 'prepared' && e.room.expected.includes(student.id) && (e.room.phase !== 'ended' || e.room.seats[student.id]))
      .map((e) => ({ id: e.id, title: e.title, phase: e.room.phase, submitted: e.room.seats[student.id]?.submittedAt != null }));
  }

  join(student: Session, examId: string): void {
    const exam = this.exam(examId);
    const room = rooms.signIn(exam.room, { studentId: student.id, pcId: student.pcId }, this.now());
    if (room !== exam.room) this.keep(exam, room);
  }

  /** What a student's PC asks for every 2 seconds. Never includes questions. */
  stateFor(student: Session, examId: string) {
    const { room, title, questions } = this.exam(examId);
    const seat = Object.hasOwn(room.seats, student.id) ? room.seats[student.id] : undefined;
    if (!seat) throw fail('not-signed-in', 'Join the exam first.');
    return {
      title, questions: questions.length, minutes: room.durationMs / 60_000, phase: room.phase, waiting: seat.waiting, submitted: seat.submittedAt !== null,
      late: (this.db.prepare('SELECT status FROM lateAnswers WHERE examId = ? AND studentId = ?').get(examId, student.id) as { status: string } | undefined)?.status ?? null,
      thisPc: seat.pcId === student.pcId, handovers: seat.handovers ?? 0, timeLeft: rooms.timeLeft(room, student.id, this.now()),
    };
  }

  paperFor(student: Session, examId: string) {
    const exam = this.exam(examId);
    this.needWriting(student, exam);
    const seed = exam.shuffle ? `${exam.id}:${student.id}` : null;
    const order = seed ? orderFor(exam.questions.map((q) => ({ id: q.id, subjectId: q.subject.id })), seed) : exam.questions.map((q) => q.id);
    return {
      questions: order.map((id) => ({ ...forStudent(exam.byId.get(id)!, seed), subject: exam.byId.get(id)!.subject })),
      ...this.answersOf(examId, student.id),
    };
  }

  /** One at a time, as a whole room opens its papers together. */
  pictureFor(student: Session, examId: string, questionId: string) {
    const exam = this.exam(examId);
    this.needWriting(student, exam);
    const picture = this.picture(examId, questionId);
    if (!picture) throw fail('no-picture', 'That question has no picture.');
    return picture;
  }

  /**
   * `rev` goes up with each change a PC makes. A save that arrives late, after a
   * newer one for the same question, is ignored, so resending is always safe.
   */
  saveAnswers(student: Session, examId: string, input: { rev: number; answers: Record<string, string | null> }): void {
    const exam = this.exam(examId);
    this.needWriting(student, exam);
    const entries = this.readAnswers(exam, input.answers);
    if (!Number.isSafeInteger(input.rev) || input.rev < 1) throw fail('bad-answer', 'That answer could not be saved.');
    const save = this.db.prepare(
      'INSERT INTO answers VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET optionId = excluded.optionId, rev = excluded.rev, savedAt = excluded.savedAt WHERE excluded.rev >= answers.rev',
    );
    transact(this.db, () => {
      for (const [questionId, optionId] of entries) save.run(examId, student.id, questionId, optionId, input.rev, this.now());
    });
  }

  private readAnswers(exam: Exam, answers: unknown): [string, string | null][] {
    const entries = Object.entries(answers ?? {}) as [string, string | null][];
    const good = entries.length <= exam.questions.length && entries.every(([questionId, optionId]) => {
      const question = exam.byId.get(questionId);
      return question && (optionId === null || question.options.some((o) => o.id === optionId));
    });
    if (!good) throw fail('bad-answer', 'That answer could not be saved.');
    return entries;
  }

  /**
   * Answers a PC still held when it was cut off. Only from a PC the student sat at.
   *
   * - The student was moved and is still writing: they go straight into the script.
   * - The script is already handed in: the main PC can't know when they were picked,
   *   so they are kept aside for the admin to decide.
   *
   * Anything the student has saved on a newer PC since the move always wins.
   */
  sendLate(student: Session, examId: string, input: { answers: Record<string, string | null> }): void {
    const exam = this.exam(examId);
    const seat = Object.hasOwn(exam.room.seats, student.id) ? exam.room.seats[student.id] : undefined;
    const movedAt = seat?.left && Object.hasOwn(seat.left, student.pcId) ? seat.left[student.pcId] : null;
    const writing = seat?.submittedAt === null;
    if (!seat || seat.submittedBy === 'student' || (writing ? movedAt === null : movedAt === null && seat.pcId !== student.pcId)) {
      throw fail('not-late', 'There is nothing to send for this exam.');
    }
    const saved = new Map((this.db.prepare('SELECT questionId, optionId, rev, savedAt FROM answers WHERE examId = ? AND studentId = ?').all(examId, student.id) as
      { questionId: string; optionId: string | null; rev: number; savedAt: number }[]).map((r) => [r.questionId, r]));
    const changed = this.readAnswers(exam, input.answers).filter(([questionId, optionId]) => {
      const now = saved.get(questionId);
      return (now?.optionId ?? null) !== optionId && !(now && movedAt !== null && now.savedAt > movedAt);
    });
    if (!changed.length) return;

    // Time ran out, but the next tick hasn't handed the script in yet. The PC tries again.
    if (writing && !rooms.timeLeft(exam.room, student.id, this.now())) throw fail('try-again', 'The exam is being handed in.');
    if (writing) {
      // Keeps the old rev and time, so whatever the new PC saves next still wins.
      const save = this.db.prepare('INSERT OR REPLACE INTO answers VALUES (?, ?, ?, ?, ?, ?)');
      transact(this.db, () => {
        for (const [questionId, optionId] of changed) save.run(examId, student.id, questionId, optionId, saved.get(questionId)?.rev ?? 0, movedAt!);
      });
      this.change(examId, (room) => rooms.handOver(room, student.id));
      return;
    }
    const before = this.db.prepare('SELECT answers, status FROM lateAnswers WHERE examId = ? AND studentId = ?').get(examId, student.id) as { answers: string; status: string } | undefined;
    if (before && before.status !== 'waiting') throw fail('not-late', 'The admin has already decided about late answers.');
    // Two PCs can both hold some. What came first stays, and the admin sees the latest arrival.
    const all = { ...Object.fromEntries(changed), ...(before ? JSON.parse(before.answers) : {}) };
    if (before && Object.keys(all).length === Object.keys(JSON.parse(before.answers)).length) return;
    transact(this.db, () => {
      this.db.prepare('INSERT OR REPLACE INTO lateAnswers (examId, studentId, answers, arrivedAt) VALUES (?, ?, ?, ?)')
        .run(examId, student.id, JSON.stringify(all), this.now());
      this.examChanged();
    });
  }

  /** Adds late answers to the script and marks it again, or leaves them out. */
  decideLate(examId: string, studentId: string, add: unknown): void {
    const exam = this.exam(examId);
    if (typeof add !== 'boolean') throw fail('bad-choice', 'Choose whether to add the answers.');
    const row = this.db.prepare("SELECT answers FROM lateAnswers WHERE examId = ? AND studentId = ? AND status = 'waiting'").get(examId, String(studentId)) as { answers: string } | undefined;
    if (!row) throw fail('no-late', 'There are no late answers waiting for this student.');
    transact(this.db, () => {
      if (add) {
        const rev = this.answersOf(examId, studentId).rev + 1;
        const save = this.db.prepare('INSERT OR REPLACE INTO answers VALUES (?, ?, ?, ?, ?, ?)');
        for (const [questionId, optionId] of Object.entries(JSON.parse(row.answers) as Record<string, string | null>)) save.run(examId, studentId, questionId, optionId, rev, this.now());
        const result = mark(exam.questions, this.answersOf(examId, studentId).answers);
        this.db.prepare('UPDATE results SET score = ?, detail = ? WHERE examId = ? AND studentId = ?').run(result.score, JSON.stringify(result), examId, studentId);
      }
      this.db.prepare('UPDATE lateAnswers SET status = ? WHERE examId = ? AND studentId = ?').run(add ? 'added' : 'left-out', examId, studentId);
      this.examChanged();
    });
  }

  submit(student: Session, examId: string): void {
    const exam = this.exam(examId);
    this.needWriting(student, exam);
    this.change(examId, (room, now) => rooms.submit(room, student.id, 'student', now));
  }

  /** The score only, and only once the school allows it. */
  resultFor(student: Session, examId: string) {
    const exam = this.exam(examId);
    const row = this.db.prepare('SELECT detail FROM results WHERE examId = ? AND studentId = ?').get(examId, student.id) as { detail: string } | undefined;
    if (!row) throw fail('no-result', 'You have no result for this exam.');
    if (exam.showResults === 'when-released' && !exam.released) throw fail('not-released', 'Your teacher has not released the results yet.');
    return JSON.parse(row.detail) as Result;
  }

  private needWriting(student: Session, exam: Exam): void {
    if (!rooms.canWrite(exam.room, { studentId: student.id, pcId: student.pcId }, this.now())) {
      throw fail('not-writing', 'You cannot answer questions right now.');
    }
  }

  // ─── Settings ──────────────────────────────────────────────────────────────

  setting(name: string): string | null {
    return (this.db.prepare('SELECT value FROM settings WHERE name = ?').get(name) as { value: string } | undefined)?.value ?? null;
  }

  setSetting(name: string, value: string): void {
    this.db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value').run(name, value);
  }
}

const hash = (token: string) => createHash('sha256').update(token).digest('base64');

/** As SQLite's NOCASE compares, which is how names are kept apart. */
const lower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

function text(value: unknown, what: string, max: number): string {
  const tidy = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!tidy || tidy.length > max) throw fail('bad-text', `Enter a ${what} of up to ${max} characters.`);
  return tidy;
}

function unique(message: string, work: () => void): void {
  try {
    work();
  } catch (err) {
    if (err instanceof Error && /UNIQUE constraint/.test(err.message)) throw fail('taken', message);
    throw err;
  }
}
