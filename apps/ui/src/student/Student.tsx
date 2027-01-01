import { useEffect, useState } from 'react';
import { api, codeOf } from '../api';
import { Brand, Field, Form, Notice, many, useAction, usePoll } from '../ui';
import { sendLate } from './answers';
import { ExamScreen } from './Exam';

export interface Me { token: string; name: string; admissionNo: string }
interface ExamRow { id: string; title: string; phase: string; submitted: boolean }

const saved = (): Me | null => {
  try { return JSON.parse(sessionStorage.getItem('student') ?? 'null'); } catch { return null; }
};

export function Student() {
  const [me, setMe] = useState<Me | null>(saved);
  const [again, setAgain] = useState(false);
  const change = (next: Me | null) => {
    if (next) sessionStorage.setItem('student', JSON.stringify(next));
    else sessionStorage.removeItem('student');
    setMe(next);
  };
  if (!me) return <SignIn again={again} onDone={(m) => { setAgain(false); change(m); }} />;
  return (
    <Home
      me={me}
      onLost={() => { setAgain(true); change(null); }}
      onLeave={() => { void api('POST', '/student/sign-out', { token: me.token }).catch(() => {}); setAgain(false); change(null); }}
    />
  );
}

function SignIn({ again, onDone }: { again: boolean; onDone: (me: Me) => void }) {
  const { busy, error, run } = useAction();
  return (
    <main className="door">
      <section className="welcome">
        <Brand light />
        <h1>Sign in for your exam</h1>
        <p>Use the admission number and PIN on your slip. Your teacher will start the exam for everyone.</p>
      </section>
      <section className="panel">
        {again && <Notice kind="info">You were signed out. Sign in again to carry on. Your answers are safe.</Notice>}
        <Form
          button="Sign in" busy={busy} error={error}
          onSubmit={(d) => run(async () => {
            const r = await api<{ token: string; name: string }>('POST', '/student/sign-in', { body: d });
            onDone({ ...r, admissionNo: d.admissionNo.trim().toLowerCase() });
          })}
        >
          <Field label="Admission number" name="admissionNo" autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus required />
          <Field label="PIN" name="pin" inputMode="numeric" autoComplete="off" maxLength={6} required hint="6 numbers" />
        </Form>
        <a className="quiet" href="/staff">I’m a teacher or admin</a>
      </section>
    </main>
  );
}

function Home({ me, onLost, onLeave }: { me: Me; onLost: () => void; onLeave: () => void }) {
  const [exam, setExam] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const list = usePoll(() => api<ExamRow[]>('GET', '/student/exams', { token: me.token }), 3000, onLost);
  useEffect(() => {
    for (const e of list.data ?? []) if (e.submitted) void sendLate(e.id, me.admissionNo, me.token);
  }, [list.data, me]);
  const { error, run, busy } = useAction();
  const open = list.data?.filter((e) => !e.submitted && e.phase !== 'ended') ?? [];

  const join = (id: string) => run(async () => {
    try {
      await api('POST', `/student/exams/${id}/join`, { token: me.token });
    } catch (err) {
      // The server checks the seat anyway; the exam screen explains how to be moved.
      if (codeOf(err) !== 'other-pc') throw err;
    }
    setExam(id);
  });
  // Usually there is one exam, so go straight to it.
  const only = open.length === 1 ? open[0].id : null;
  useEffect(() => { if (only && !exam && !left) void join(only); }, [only, exam, left]);

  if (exam) return <ExamScreen id={exam} me={me} onLost={onLost} onExit={() => { setLeft(true); setExam(null); list.refresh(); }} onLeave={onLeave} />;
  return (
    <div className="page">
      <header className="bar"><Brand /><span className="who">{me.name}</span><button onClick={onLeave}>Sign out</button></header>
      <main className="narrow">
        <h1>Your exams</h1>
        {(error || list.error) && <Notice>{error || list.error}</Notice>}
        {list.data && !list.data.length && <p className="lead">No exam is open for you yet. This page updates by itself, so wait here until your teacher opens sign-in.</p>}
        <ul className="cards">
          {list.data?.map((e) => (
            <li key={e.id}>
              <div><b>{e.title}</b><small>{e.submitted ? 'Submitted' : e.phase === 'ended' ? 'Over' : e.phase === 'signin' ? 'Sign-in is open' : 'In progress'}</small></div>
              {e.submitted ? <Result id={e.id} token={me.token} /> : e.phase !== 'ended' && <button className="main" disabled={busy} onClick={() => join(e.id)}>Go in</button>}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

export function Result({ id, token }: { id: string; token: string }) {
  const r = usePoll(() => api<{ score: number; correct: number; subjects: { name: string; correct: number; total: number }[] }>('GET', `/student/exams/${id}/result`, { token }), 15_000);
  if (!r.data) return <small>{r.error || 'Checking your result…'}</small>;
  return (
    <div className="result">
      <strong>{r.data.score}%</strong>
      <small>{many(r.data.correct, 'correct answer')}</small>
      {r.data.subjects.length > 1 && r.data.subjects.map((s) => <small key={s.name}>{s.name}: {s.correct} of {s.total}</small>)}
    </div>
  );
}
