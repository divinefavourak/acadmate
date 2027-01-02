import { DatabaseSync } from 'node:sqlite';
import { EngineError } from '../../core/src/index.ts';

/** Each entry runs once, in order. Add to the end; never change one that has shipped. */
const MIGRATIONS = [
  `
  CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE packs (
    subjectId TEXT PRIMARY KEY, version INTEGER NOT NULL,
    data BLOB NOT NULL, key BLOB NOT NULL
  ) STRICT;
  CREATE TABLE staff (
    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'teacher')), secret TEXT NOT NULL
  ) STRICT;
  CREATE TABLE classes (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE) STRICT;
  CREATE TABLE students (
    id TEXT PRIMARY KEY, admissionNo TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    classId TEXT NOT NULL REFERENCES classes(id), secret TEXT NOT NULL
  ) STRICT;
  CREATE INDEX students_class ON students(classId);
  CREATE TABLE exams (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, minutes INTEGER NOT NULL,
    shuffle INTEGER NOT NULL, showResults TEXT NOT NULL CHECK (showResults IN ('at-once', 'when-released')),
    released INTEGER NOT NULL DEFAULT 0, createdBy TEXT NOT NULL, createdAt INTEGER NOT NULL,
    paper TEXT NOT NULL, room TEXT
  ) STRICT;
  CREATE TABLE examClasses (
    examId TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE, classId TEXT NOT NULL REFERENCES classes(id),
    PRIMARY KEY (examId, classId)
  ) STRICT;
  CREATE TABLE answers (
    examId TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE, studentId TEXT NOT NULL REFERENCES students(id),
    questionId TEXT NOT NULL, optionId TEXT, rev INTEGER NOT NULL, savedAt INTEGER NOT NULL,
    PRIMARY KEY (examId, studentId, questionId)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE results (
    examId TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE, studentId TEXT NOT NULL REFERENCES students(id),
    submittedAt INTEGER NOT NULL, submittedBy TEXT NOT NULL, score REAL NOT NULL, detail TEXT NOT NULL,
    PRIMARY KEY (examId, studentId)
  ) STRICT;
  `,
  // Answers that reached the main PC after the script was handed in.
  `
  CREATE TABLE lateAnswers (
    examId TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE, studentId TEXT NOT NULL REFERENCES students(id),
    answers TEXT NOT NULL, arrivedAt INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'added', 'left-out')),
    PRIMARY KEY (examId, studentId)
  ) STRICT;
  `,
  // Questions the school's own teachers write.
  `
  CREATE TABLE questionSets (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL,
    ownerId TEXT NOT NULL REFERENCES staff(id), createdAt INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE ownQuestions (
    id TEXT PRIMARY KEY, setId TEXT NOT NULL REFERENCES questionSets(id) ON DELETE CASCADE, place INTEGER NOT NULL,
    text TEXT NOT NULL, options TEXT NOT NULL, right INTEGER, image TEXT
  ) STRICT;
  CREATE INDEX ownQuestions_set ON ownQuestions(setId, place);
  `,
];

export type Db = DatabaseSync;

export function openDb(file: string, migrations: readonly string[] = MIGRATIONS): Db {
  const db = new DatabaseSync(file);
  // FULL: a saved answer is on the disk before the student's PC is told so, even if the power goes.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: done } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (done > migrations.length) {
    db.close();
    throw new EngineError('newer', 'This data was made by a newer version of Acadmate. Update the app.');
  }
  for (let i = done; i < migrations.length; i++) {
    transact(db, () => db.exec(`${migrations[i]}; PRAGMA user_version = ${i + 1};`));
  }
  return db;
}

export function transact<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = work();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
