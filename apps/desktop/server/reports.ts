/** What the results of finished exams say about a class, a student or a paper. */
import { EngineError, type Result, type Tally } from '../../core/src/index.ts';
import type { Db } from './db.ts';

type Named = Tally & { name: string };
interface Row { examId: string; title: string; studentId: string; score: number; submittedAt: number; detail: string }

/** Too few questions say nothing about a topic. */
const ENOUGH = 5;

/** About the students in the class now, wherever they were when they sat each exam. */
export function classReport(db: Db, classId: string, ended: string[]) {
  const group = db.prepare('SELECT id, name FROM classes WHERE id = ?').get(classId) as { id: string; name: string } | undefined;
  if (!group) throw new EngineError('no-class', 'That class was not found.');
  const students = db.prepare('SELECT id, name, admissionNo FROM students WHERE classId = ? ORDER BY name').all(classId) as { id: string; name: string; admissionNo: string }[];
  const rows = results(db, ended, 'r.studentId IN (SELECT id FROM students WHERE classId = ?)', classId);
  const exams = new Map<string, { id: string; title: string; at: number; scores: number[] }>();
  for (const r of rows) {
    const exam = exams.get(r.examId) ?? { id: r.examId, title: r.title, at: r.submittedAt, scores: [] };
    exam.scores.push(r.score);
    exam.at = Math.min(exam.at, r.submittedAt);
    exams.set(r.examId, exam);
  }
  return {
    ...group,
    students: students.map((s) => {
      const scores = rows.filter((r) => r.studentId === s.id).map((r) => r.score);
      return { ...s, exams: scores.length, average: average(scores) };
    }),
    exams: [...exams.values()].sort((a, b) => b.at - a.at).map(({ scores, ...e }) => ({ ...e, sat: scores.length, average: average(scores)! })),
    ...strengths(rows),
  };
}

export function studentReport(db: Db, studentId: string, ended: string[]) {
  const who = db.prepare('SELECT s.id, s.name, s.admissionNo, c.name AS class FROM students s JOIN classes c ON c.id = s.classId WHERE s.id = ?').get(studentId) as
    { id: string; name: string; admissionNo: string; class: string } | undefined;
  if (!who) throw new EngineError('no-student', 'That student was not found.');
  const rows = results(db, ended, 'r.studentId = ?', studentId);
  const place = db.prepare('SELECT count(*) AS n, coalesce(sum(score > ?), 0) AS above FROM results WHERE examId = ?');
  return {
    ...who,
    average: average(rows.map((r) => r.score)),
    exams: rows.sort((a, b) => b.submittedAt - a.submittedAt).map((r) => {
      const { n, above } = place.get(r.score, r.examId) as { n: number; above: number };
      const { subjects } = JSON.parse(r.detail) as Result;
      return { id: r.examId, title: r.title, at: r.submittedAt, score: r.score, position: above + 1, of: n, subjects: subjects.map(({ name, correct, total }) => ({ name, correct, total })) };
    }),
    ...strengths(rows),
  };
}

/** How many got each question right, and what the others chose. Hardest first. */
export function questionReport(db: Db, examId: string, questions: readonly { id: string; text: string; image: string | null; subject: { name: string }; options: { id: string; label: string; text: string; isCorrect: boolean }[] }[]) {
  const { n: sat } = db.prepare('SELECT count(*) AS n FROM results WHERE examId = ?').get(examId) as { n: number };
  const chosen = new Map(
    (db.prepare('SELECT a.questionId, a.optionId, count(*) AS n FROM answers a JOIN results r ON r.examId = a.examId AND r.studentId = a.studentId WHERE a.examId = ? GROUP BY a.questionId, a.optionId').all(examId) as { questionId: string; optionId: string | null; n: number }[])
      .map((a) => [`${a.questionId}|${a.optionId}`, a.n]),
  );
  return {
    sat,
    questions: questions
      .map((q) => {
        const options = q.options.map((o) => ({ label: o.label, text: o.text, right: o.isCorrect, chosen: chosen.get(`${q.id}|${o.id}`) ?? 0 }));
        return { id: q.id, text: q.text, image: q.image, subject: q.subject.name, options, correct: options.filter((o) => o.right).reduce((n, o) => n + o.chosen, 0), unanswered: sat - options.reduce((n, o) => n + o.chosen, 0) };
      })
      .sort((a, b) => a.correct - b.correct),
  };
}

function results(db: Db, ended: string[], where: string, value: string): Row[] {
  const done = new Set(ended);
  return (db.prepare(`SELECT r.examId, e.title, r.studentId, r.score, r.submittedAt, r.detail FROM results r JOIN exams e ON e.id = r.examId WHERE ${where}`).all(value) as unknown as Row[]).filter((r) => done.has(r.examId));
}

function strengths(rows: Row[]) {
  const subjects = new Map<string, Named>();
  const topics = new Map<string, Named>();
  const add = (to: Map<string, Named>, key: string, t: Named) => {
    const sum = to.get(key) ?? { name: t.name, correct: 0, total: 0 };
    to.set(key, { name: t.name, correct: sum.correct + t.correct, total: sum.total + t.total });
  };
  for (const r of rows) {
    const detail = JSON.parse(r.detail) as Result;
    // By name, so a teacher's Physics and Acadmate's Physics count together.
    for (const s of detail.subjects) add(subjects, s.name.toLowerCase(), s);
    for (const t of detail.topics) add(topics, t.topicId, t);
  }
  const rate = (t: Tally) => t.correct / t.total;
  return {
    subjects: [...subjects.values()].sort((a, b) => a.name.localeCompare(b.name)),
    weakTopics: [...topics.values()].filter((t) => t.total >= ENOUGH && rate(t) < 0.5).sort((a, b) => rate(a) - rate(b)).slice(0, 10),
  };
}

const average = (scores: number[]) => (scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null);
