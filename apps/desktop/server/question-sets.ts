/** Questions a school's teachers write. A teacher sees their own sets, and an admin sees all. */
import { randomUUID } from 'node:crypto';
import { EngineError, pacedMinutes, shuffle, type PackContents } from '../../core/src/index.ts';
import { transact, type Db } from './db.ts';

export const LABELS = ['A', 'B', 'C', 'D', 'E'];
const MOST_QUESTIONS = 300;
const BIGGEST_IMAGE = 700_000;

export interface Who { id: string; role: string | null }
export interface Picture { type: string; base64: string }
export interface OwnQuestion {
  text: string;
  options: string[];
  /** Which option is right, from 0. Null until someone says. */
  right: number | null;
  /** Left out to keep the picture as it is. */
  image?: Picture | null;
}
export interface OwnPlan { kind: 'own'; setIds: string[]; count?: number }
interface SetRow { id: string; title: string; subject: string; ownerId: string }
interface QuestionRow { id: string; setId: string; text: string; options: string; right: number | null; image: string | null }

const fail = (code: string, message: string) => new EngineError(code, message);

export function listSets(db: Db, who: Who) {
  return db
    .prepare(`SELECT s.id, s.title, s.subject, p.name AS owner, count(q.id) AS questions, count(q.id) - count(q.right) AS unanswered
      FROM questionSets s JOIN staff p ON p.id = s.ownerId LEFT JOIN ownQuestions q ON q.setId = s.id
      WHERE ?1 = 'admin' OR s.ownerId = ?2 GROUP BY s.id ORDER BY s.createdAt DESC, s.title`)
    .all(who.role, who.id);
}

export function addSet(db: Db, who: Who, input: { title: unknown; subject: unknown }, now: number): string {
  const id = randomUUID();
  db.prepare('INSERT INTO questionSets VALUES (?, ?, ?, ?, ?)').run(id, line(input.title, 'title', 120), line(input.subject, 'subject', 60), who.id, now);
  return id;
}

export function renameSet(db: Db, who: Who, id: string, input: { title: unknown; subject: unknown }): void {
  mine(db, who, id);
  db.prepare('UPDATE questionSets SET title = ?, subject = ? WHERE id = ?').run(line(input.title, 'title', 120), line(input.subject, 'subject', 60), id);
}

/** Exams already made from it keep their own copy. */
export function removeSet(db: Db, who: Who, id: string): void {
  mine(db, who, id);
  db.prepare('DELETE FROM questionSets WHERE id = ?').run(id);
}

/** Without the pictures, which can be 200 MB in a full set. Each is asked for on its own. */
export function readSet(db: Db, who: Who, id: string) {
  const { ownerId: _, ...set } = mine(db, who, id);
  return {
    ...set,
    questions: questionsIn(db, id).map(({ id, text, options, right, pictured }) => ({ id, text, options: JSON.parse(options) as string[], right, pictured: pictured === 1 })),
  };
}

export function pictureOf(db: Db, who: Who, id: string): Picture | null {
  const { image } = ownQuestion(db, who, id);
  return image ? (JSON.parse(image) as Picture) : null;
}

/** All or none, after the ones already there. */
export function addQuestions(db: Db, who: Who, setId: string, list: OwnQuestion[]): void {
  mine(db, who, setId);
  if (!Array.isArray(list) || !list.length) throw fail('bad-list', 'There are no questions to add.');
  const tidy = list.map((q, i) => check(q, list.length > 1 ? `Question ${i + 1}: ` : ''));
  transact(db, () => {
    const { n, last } = db.prepare('SELECT count(*) AS n, coalesce(max(place), 0) AS last FROM ownQuestions WHERE setId = ?').get(setId) as { n: number; last: number };
    if (n + tidy.length > MOST_QUESTIONS) throw fail('too-many', `A set can hold ${MOST_QUESTIONS} questions. Start another set for the rest.`);
    const add = db.prepare('INSERT INTO ownQuestions VALUES (?, ?, ?, ?, ?, ?, ?)');
    tidy.forEach((q, i) => add.run(randomUUID(), setId, last + i + 1, q.text, JSON.stringify(q.options), q.right, q.image ? JSON.stringify(q.image) : null));
  });
}

export function changeQuestion(db: Db, who: Who, id: string, input: OwnQuestion): void {
  const old = ownQuestion(db, who, id);
  const q = check(input, '');
  const image = q.image === undefined ? old.image : q.image && JSON.stringify(q.image);
  db.prepare('UPDATE ownQuestions SET text = ?, options = ?, right = ?, image = ? WHERE id = ?').run(q.text, JSON.stringify(q.options), q.right, image, id);
}

export function removeQuestion(db: Db, who: Who, id: string): void {
  ownQuestion(db, who, id);
  db.prepare('DELETE FROM ownQuestions WHERE id = ?').run(id);
}

/** Copies the questions, so changing a set never changes an exam. */
export function paperFrom(db: Db, who: Who, plan: OwnPlan) {
  const ids = Array.isArray(plan.setIds) ? [...new Set(plan.setIds)] : [];
  if (!ids.length || ids.length > 20) throw fail('bad-plan', 'Choose your questions.');
  const all = ids.flatMap((setId) => {
    const set = mine(db, who, String(setId));
    const rows = questionsIn(db, set.id);
    const waiting = rows.filter((q) => q.right === null).length;
    if (waiting) throw fail('no-answer', `${set.title} has ${waiting} ${waiting === 1 ? 'question' : 'questions'} with no right answer chosen. Choose ${waiting === 1 ? 'it' : 'them'} first.`);
    return rows.map((q) => ({
      id: q.id, text: q.text, image: q.pictured ? q.id : null, year: null, school: null, examType: null, difficulty: 'MEDIUM', topicId: null, proseTextId: null, explanation: null,
      options: (JSON.parse(q.options) as string[]).map((text, i) => ({ id: `${q.id}-${LABELS[i]}`, label: LABELS[i], text, isCorrect: i === q.right })),
      // Two sets for one subject count as one subject.
      subject: { id: `own:${set.subject.toLowerCase()}`, name: set.subject }, topic: null,
    }));
  });
  if (!all.length) throw fail('no-questions', 'These sets have no questions yet.');
  const count = plan.count ?? all.length;
  if (!Number.isInteger(count) || count < 1 || count > 300) throw fail('bad-count', 'Choose between 1 and 300 questions.');
  // A fair pick from all of them, still in the order they were written.
  const picked = new Set(count < all.length ? shuffle(all).slice(0, count).map((q) => q.id) : all.map((q) => q.id));
  const questions = all.filter((q) => picked.has(q.id));
  const images: PackContents['images'] = {};
  const picture = db.prepare('SELECT image FROM ownQuestions WHERE id = ?');
  for (const q of questions) if (q.image) images[q.id] = JSON.parse((picture.get(q.id) as { image: string }).image) as Picture;
  return { questions, images, minutes: pacedMinutes(questions.length) };
}

/** Says which have pictures, but doesn't load them: there can be far more than are needed. */
const questionsIn = (db: Db, setId: string) =>
  db.prepare('SELECT id, text, options, right, image IS NOT NULL AS pictured FROM ownQuestions WHERE setId = ? ORDER BY place').all(setId) as unknown as (Omit<QuestionRow, 'image' | 'setId'> & { pictured: number })[];

function mine(db: Db, who: Who, id: string): SetRow {
  const set = db.prepare('SELECT id, title, subject, ownerId FROM questionSets WHERE id = ?').get(id) as SetRow | undefined;
  if (!set || (who.role !== 'admin' && set.ownerId !== who.id)) throw fail('no-set', 'Those questions were not found.');
  return set;
}

function ownQuestion(db: Db, who: Who, id: string): QuestionRow {
  const q = db.prepare('SELECT id, setId, text, options, right, image FROM ownQuestions WHERE id = ?').get(id) as QuestionRow | undefined;
  if (!q) throw fail('no-set', 'That question was not found.');
  mine(db, who, q.setId);
  return q;
}

function check(q: OwnQuestion, where: string): OwnQuestion {
  const text = words(q?.text, 6000);
  if (!text) throw fail('bad-question', `${where}Write the question, in up to 6,000 characters.`);
  const options = Array.isArray(q.options) ? q.options.map((o) => words(o, 1000)) : [];
  if (options.length < 2 || options.length > LABELS.length || options.some((o) => !o)) throw fail('bad-question', `${where}Give 2 to 5 options, with none left empty.`);
  const right = q.right ?? null;
  if (right !== null && (!Number.isInteger(right) || right < 0 || right >= options.length)) throw fail('bad-question', `${where}Choose which option is right.`);
  const { image } = q;
  if (image && (!/^image\/(png|jpeg|webp|gif)$/.test(image.type) || typeof image.base64 !== 'string' || image.base64.length > BIGGEST_IMAGE || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.base64))) {
    throw fail('bad-image', `${where}That picture can’t be used. Choose a PNG or JPEG.`);
  }
  return { text, options, right, image: image && { type: image.type, base64: image.base64 } };
}

/** Keeps line breaks. Lines drawn to fill in would otherwise be read as italics. */
function words(value: unknown, max: number): string {
  const tidy = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/_{2,}/g, '……').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : '';
  return tidy.length > max ? '' : tidy;
}

function line(value: unknown, what: string, max: number): string {
  const tidy = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!tidy || tidy.length > max) throw fail('bad-text', `Enter a ${what} of up to ${max} characters.`);
  return tidy;
}
