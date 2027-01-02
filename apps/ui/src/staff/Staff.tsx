import { useEffect, useState } from 'react';
import { api } from '../api';
import { Brand, Field, Form, Notice, many, useAction, usePoll } from '../ui';
import { AT_MAIN_PC, BackupWarning, RestoreForm, type BackupsView } from './Backups';
import { ExamPage } from './ExamPage';
import { NewExam } from './NewExam';
import { Reports } from './Reports';
import { LicenceWarning, SchoolPage, type MainPc } from './SchoolPage';
import { Questions } from './Questions';
import { Students } from './Students';

export interface StaffMe { token: string; name: string; role: 'admin' | 'teacher' }
export interface ExamSummary { id: string; title: string; phase: 'prepared' | 'signin' | 'running' | 'paused' | 'ended'; questions: number; minutes: number; released: boolean; showResults: 'at-once' | 'when-released' }
export const PHASE = { prepared: 'Ready to open', signin: 'Sign-in open', running: 'In progress', paused: 'Paused', ended: 'Finished' } as const;

const saved = (): StaffMe | null => {
  try { return JSON.parse(sessionStorage.getItem('staff') ?? 'null'); } catch { return null; }
};
type View = { name: 'exams' | 'new' | 'questions' | 'students' | 'reports' | 'staff' | 'school' } | { name: 'exam'; id: string };

export function Staff() {
  const [me, setMe] = useState<StaffMe | null>(saved);
  const [view, setView] = useState<View>({ name: 'exams' });
  const [message, setMessage] = useState('');
  const change = (next: StaffMe | null) => {
    if (next) sessionStorage.setItem('staff', JSON.stringify(next));
    else sessionStorage.removeItem('staff');
    setMe(next);
  };
  if (!me) return <Door message={message} onRestored={setMessage} onDone={(next) => { if (next.role !== 'admin' && (view.name === 'school' || view.name === 'staff')) setView({ name: 'exams' }); setMessage(''); change(next); }} />;
  return <Inside key={me.token} me={me} view={view} setView={setView} out={() => change(null)} onRestored={(text) => { setMessage(text); setView({ name: 'exams' }); change(null); }} />;
}

function Inside({ me, view, setView, out, onRestored }: { me: StaffMe; view: View; setView: (v: View) => void; out: () => void; onRestored: (message: string) => void }) {
  const pc = usePoll(() => api<MainPc>('GET', '/licence', { token: me.token }), 3000, out);
  const admin = me.role === 'admin';
  useEffect(() => { window.scrollTo(0, 0); }, [view]);
  const backups = usePoll<BackupsView | null>(() => (admin ? api('GET', '/backups', { token: me.token }) : Promise.resolve(null)), 10_000);
  const tab = (name: 'exams' | 'questions' | 'students' | 'reports' | 'staff' | 'school', label: string) => (
    <button className={view.name === name || (name === 'exams' && (view.name === 'new' || view.name === 'exam')) ? 'on' : ''} onClick={() => setView({ name })}>{label}</button>
  );
  return (
    <div className="page">
      <header className="bar">
        <Brand />
        <nav aria-label="Main">{tab('exams', 'Exams')}{tab('questions', 'Questions')}{tab('students', 'Students')}{tab('reports', 'Reports')}{admin && tab('staff', 'Staff')}{admin && tab('school', 'School')}</nav>
        <span className="who">{me.name}</span>
        <button onClick={() => { void api('POST', '/staff/sign-out', { token: me.token }).catch(() => {}); out(); }}>Sign out</button>
      </header>
      <main className="wide">
        {pc.data?.licence && <LicenceWarning licence={pc.data.licence} admin={admin} />}
        {backups.data && <BackupWarning backups={backups.data} />}
        {view.name === 'school' && admin && <SchoolPage me={me} pc={pc.data} error={pc.error} refresh={pc.refresh} backups={backups.data} refreshBackups={backups.refresh} onRestored={onRestored} />}
        {view.name === 'exams' && <Exams me={me} onOut={out} onNew={() => setView({ name: 'new' })} onOpen={(id) => setView({ name: 'exam', id })} />}
        {view.name === 'new' && <NewExam me={me} onDone={(id) => setView({ name: 'exam', id })} onCancel={() => setView({ name: 'exams' })} />}
        {view.name === 'exam' && <ExamPage key={view.id} id={view.id} me={me} onOut={out} onBack={() => setView({ name: 'exams' })} />}
        {view.name === 'questions' && <Questions me={me} onOut={out} />}
        {view.name === 'students' && <Students me={me} onOut={out} />}
        {view.name === 'reports' && <Reports me={me} onOut={out} />}
        {view.name === 'staff' && me.role === 'admin' && <StaffList me={me} onOut={out} />}
      </main>
    </div>
  );
}

function Door({ message, onDone, onRestored }: { message: string; onDone: (me: StaffMe) => void; onRestored: (message: string) => void }) {
  const [restoring, setRestoring] = useState(false);
  const [uploading, setUploading] = useState(false);
  const hello = usePoll(() => api<{ needsSetup: boolean }>('GET', '/hello'), 5000);
  const { busy, error, run } = useAction();
  const setup = hello.data?.needsSetup;
  const signIn = async (d: Record<string, string>) => onDone(await api<StaffMe>('POST', '/staff/sign-in', { body: d }));
  return (
    <main className="door">
      <section className="welcome">
        <Brand light />
        <h1>{setup ? 'Set up your school' : 'Run your school’s exams'}</h1>
        <p>{setup ? 'Create the first admin. The admin adds students and staff, and is the one who starts exams.' : 'Teachers prepare exams. The admin opens sign-in and starts them for everyone.'}</p>
      </section>
      <section className="panel">
        {hello.error && <Notice>{hello.error}</Notice>}
        {message && <Notice kind="good">{message}</Notice>}
        {setup && restoring && <><h2>Restore a backup</h2><RestoreForm onBusy={setUploading} onRestored={(text) => { onRestored(text); setRestoring(false); hello.refresh(); }} /></>}
        {hello.data && !(setup && restoring) && (
          <Form
            key={String(setup)} button={setup ? 'Create admin' : 'Sign in'} busy={busy} error={error}
            onSubmit={(d) => run(async () => {
              if (setup) {
                if (d.password !== d.again) throw new Error('The two passwords are not the same.');
                await api('POST', '/setup', { body: { name: d.name, username: d.username, password: d.password } });
              }
              await signIn({ username: d.username, password: d.password });
            })}
          >
            {setup && <Field label="Your name" name="name" required maxLength={120} autoFocus />}
            <Field label="Username" name="username" required maxLength={60} autoComplete="username" spellCheck={false} autoFocus={!setup} />
            <Field label="Password" name="password" type="password" required minLength={setup ? 8 : undefined} autoComplete={setup ? 'new-password' : 'current-password'} hint={setup ? 'At least 8 characters. Write it down somewhere safe.' : undefined} />
            {setup && <Field label="Password again" name="again" type="password" required autoComplete="new-password" />}
          </Form>
        )}
        {setup && !AT_MAIN_PC && <Notice kind="info">Set up the school, or restore a backup, on the main computer itself.</Notice>}
        {setup && AT_MAIN_PC && <p><button className="quiet" disabled={uploading} onClick={() => setRestoring(!restoring)}>{restoring ? 'Set up a new school instead' : 'Moving from another computer? Restore a backup'}</button></p>}
        <a className="quiet" href="/">I’m a student</a>
      </section>
    </main>
  );
}

function Exams({ me, onOut, onNew, onOpen }: { me: StaffMe; onOut: () => void; onNew: () => void; onOpen: (id: string) => void }) {
  const { data, error } = usePoll(() => api<ExamSummary[]>('GET', '/exams', { token: me.token }), 4000, onOut);
  const order = { running: 0, paused: 0, signin: 1, prepared: 2, ended: 3 };
  const list = data && [...data].reverse().sort((a, b) => order[a.phase] - order[b.phase]);
  return (
    <>
      <div className="title"><h1>Exams</h1><button className="main" onClick={onNew}>New exam</button></div>
      {error && <Notice>{error}</Notice>}
      {list && !list.length && <p className="lead">No exams yet. Add your students first, then create an exam for their class.</p>}
      <ul className="cards">
        {list?.map((e) => (
          <li key={e.id}>
            <div><b>{e.title}</b><small>{many(e.questions, 'question')}, {many(e.minutes, 'minute')}</small></div>
            <span className={`tag ${e.phase}`}>{PHASE[e.phase]}</span>
            <button onClick={() => onOpen(e.id)}>{e.phase === 'ended' ? 'See results' : 'Open'}</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function StaffList({ me, onOut }: { me: StaffMe; onOut: () => void }) {
  const { data, error, refresh } = usePoll(() => api<{ id: string; name: string; username: string; role: string }[]>('GET', '/staff', { token: me.token }), 30_000, onOut);
  const action = useAction();
  const [turn, setTurn] = useState(0);
  return (
    <>
      <h1>Staff</h1>
      {error && <Notice>{error}</Notice>}
      <div className="split">
        <table><thead><tr><th>Name</th><th>Username</th><th>Can</th></tr></thead>
          <tbody>{data?.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.username}</td><td>{s.role === 'admin' ? 'Do everything' : 'Prepare exams, see results'}</td></tr>)}</tbody></table>
        <section className="panel">
          <h2>Add someone</h2>
          <Form key={turn} button="Add" busy={action.busy} error={action.error} onSubmit={(d) => action.run(async () => { await api('POST', '/staff', { token: me.token, body: d }); setTurn((n) => n + 1); refresh(); })}>
            <Field label="Name" name="name" required maxLength={120} />
            <Field label="Username" name="username" required maxLength={60} spellCheck={false} autoComplete="off" />
            <Field label="Password" name="password" type="password" required minLength={8} autoComplete="new-password" hint="At least 8 characters" />
            <label className="field"><span>Role</span><select name="role" defaultValue="teacher"><option value="teacher">Teacher: prepares exams, sees results</option><option value="admin">Admin: does everything, starts exams</option></select></label>
          </Form>
        </section>
      </div>
    </>
  );
}
