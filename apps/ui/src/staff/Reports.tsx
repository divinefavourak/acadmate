import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import MathText from '@/app/components/MathText';
import { api } from '../api';
import { Notice, many, usePoll } from '../ui';
import { saveSheet } from './excel';
import type { StaffMe } from './Staff';

interface Tally { name: string; correct: number; total: number }
interface ClassReport { id: string; name: string; students: { id: string; name: string; admissionNo: string; exams: number; average: number | null }[]; exams: { id: string; title: string; at: number; sat: number; average: number }[]; subjects: Tally[]; weakTopics: Tally[] }
interface StudentReport { id: string; name: string; admissionNo: string; class: string; average: number | null; exams: { id: string; title: string; at: number; score: number; position: number; of: number; subjects: Tally[] }[]; subjects: Tally[]; weakTopics: Tally[] }

const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const percent = (t: Tally) => Math.round((t.correct / t.total) * 100);

export function Reports({ me, onOut }: { me: StaffMe; onOut: () => void }) {
  const classes = usePoll(() => api<{ id: string; name: string }[]>('GET', '/classes', { token: me.token }), 30_000, onOut);
  const [at, setAt] = useState('');
  const [student, setStudent] = useState('');
  const id = classes.data?.some((c) => c.id === at) ? at : classes.data?.[0]?.id;
  if (student) return <OneStudent key={student} id={student} me={me} onBack={() => setStudent('')} />;
  return (
    <>
      <h1>Reports</h1>
      {classes.error && <Notice>{classes.error}</Notice>}
      {classes.data && !classes.data.length && <p className="lead">Reports appear once your classes have finished an exam.</p>}
      <div className="tabs">{classes.data?.map((c) => <button key={c.id} className={c.id === id ? 'on' : ''} onClick={() => setAt(c.id)}>{c.name}</button>)}</div>
      {id && <OneClass key={id} id={id} me={me} onStudent={setStudent} />}
    </>
  );
}

function OneClass({ id, me, onStudent }: { id: string; me: StaffMe; onStudent: (id: string) => void }) {
  const { data: r, error } = usePoll(() => api<ClassReport>('GET', `/reports/class/${id}`, { token: me.token }), 30_000);
  if (!r) return error ? <Notice>{error}</Notice> : <p>One moment…</p>;
  if (!r.exams.length) return <p className="lead">Nobody in {r.name} has finished an exam yet.</p>;
  const order = [...r.students].sort((a, b) => (b.average ?? -1) - (a.average ?? -1) || a.name.localeCompare(b.name));
  const save = () => saveSheet(`${r.name} report`, [['Student', 'Admission number', 'Exams', 'Average (%)'], ...order.map((s) => [s.name, s.admissionNo, s.exams, s.average])]);
  const students = (buttons: boolean) => (
    <table><thead><tr><th>Student</th><th>Exams</th><th>Average</th>{buttons && <th><span className="hide">Actions</span></th>}</tr></thead>
      <tbody>{order.map((s) => <tr key={s.id}><td>{s.name}<small>{s.admissionNo}</small></td><td>{s.exams}</td><td>{s.average === null ? '' : <b>{s.average}%</b>}</td>{buttons && <td className="acts"><button onClick={() => onStudent(s.id)}>Report</button></td>}</tr>)}</tbody></table>
  );
  const exams = <table><thead><tr><th>Exam</th><th>Sat it</th><th>Average</th></tr></thead><tbody>{r.exams.map((e) => <tr key={e.id}><td>{e.title}<small>{day(e.at)}</small></td><td>{e.sat}</td><td>{e.average}%</td></tr>)}</tbody></table>;
  return (
    <>
      <div className="row"><button onClick={save}>Save to Excel</button><button onClick={() => print()}>Print</button></div>
      <div className="split">
        <div className="stack">{students(true)}</div>
        <div className="stack"><Strengths of={r} /><section className="panel"><h2>Exams</h2>{exams}</section></div>
      </div>
      <Print title={`${r.name} report`}>{students(false)}<h2>Exams</h2>{exams}<Strengths of={r} /></Print>
    </>
  );
}

function OneStudent({ id, me, onBack }: { id: string; me: StaffMe; onBack: () => void }) {
  const { data: r, error } = usePoll(() => api<StudentReport>('GET', `/reports/student/${id}`, { token: me.token }), 30_000);
  const back = <button className="quiet" onClick={onBack}>All reports</button>;
  if (!r) return <>{back}{error ? <Notice>{error}</Notice> : <p>One moment…</p>}</>;
  const lead = `${r.class}, ${r.admissionNo}. ${r.average === null ? 'No finished exams yet.' : `Average ${r.average}% over ${many(r.exams.length, 'exam')}.`}`;
  const exams = r.exams.length > 0 && (
    <table><thead><tr><th>Exam</th><th>Score</th><th>Position</th><th>Subjects</th></tr></thead>
      <tbody>{r.exams.map((e) => <tr key={e.id}><td>{e.title}<small>{day(e.at)}</small></td><td><b>{e.score}%</b></td><td>{e.position} of {e.of}</td><td>{e.subjects.map((s) => `${s.name} ${s.correct}/${s.total}`).join(', ')}</td></tr>)}</tbody></table>
  );
  return (
    <>
      {back}
      <div className="title"><h1>{r.name}</h1>{exams && <button onClick={() => print()}>Print</button>}</div>
      <p className="lead">{lead}</p>
      {exams && <div className="split"><div className="stack">{exams}</div><div className="stack"><Strengths of={r} /></div></div>}
      {exams && <Print title={r.name}><p>{lead}</p>{exams}<Strengths of={r} /></Print>}
    </>
  );
}

const Print = ({ title, children }: { title: string; children: ReactNode }) => createPortal(<div className="paper sheet-print"><h1>{title}</h1>{children}</div>, document.body);

function Strengths({ of: { subjects, weakTopics } }: { of: { subjects: Tally[]; weakTopics: Tally[] } }) {
  return (
    <>
      <section className="panel"><h2>Subjects</h2>{subjects.map((s) => <Bar key={s.name} tally={s} />)}</section>
      <section className="panel"><h2>Topics to revise</h2>
        {weakTopics.length ? weakTopics.map((t) => <Bar key={t.name} tally={t} />) : <p>None stand out yet. A topic shows here when fewer than half its answers are right, over at least 5 questions.</p>}</section>
    </>
  );
}

const Bar = ({ tally }: { tally: Tally }) => <div className="bar-row"><span>{tally.name}</span><b>{percent(tally)}%</b><i><u style={{ width: `${percent(tally)}%` }} /></i><small>{tally.correct} of {tally.total} right</small></div>;

type Pictures = Record<string, { type: string; base64: string }>;
interface QuestionsReport { sat: number; questions: { id: string; text: string; image: string | null; subject: string; correct: number; unanswered: number; options: { label: string; text: string; right: boolean; chosen: number }[] }[] }

/** On a finished exam: which questions to go over in class. */
export function QuestionResults({ examId, me }: { examId: string; me: StaffMe }) {
  const [open, setOpen] = useState(false);
  return <section className="stack"><button onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide questions' : 'See how each question went'}</button>{open && <QuestionList examId={examId} me={me} />}</section>;
}

function QuestionList({ examId, me }: { examId: string; me: StaffMe }) {
  const { data, error } = usePoll(() => api<QuestionsReport>('GET', `/exams/${examId}/questions`, { token: me.token }), 60_000);
  // Once only: they can be large, and never change.
  const [pictures, setPictures] = useState<Pictures>({});
  useEffect(() => { api<Pictures>('GET', `/exams/${examId}/pictures`, { token: me.token, timeout: 60_000 }).then(setPictures, () => {}); }, [examId]);
  const [all, setAll] = useState(false);
  if (!data) return error ? <Notice>{error}</Notice> : <p>One moment…</p>;
  const shown = all ? data.questions : data.questions.slice(0, 10);
  return (
    <>
      <p>Hardest first. Options are in their original order, which students may have seen shuffled.</p>
      <ol className="own small tall">
        {shown.map((q) => {
          const image = q.image ? pictures[q.image] : null;
          return <li key={q.id}>
            <small>{q.subject}. {q.correct} of {data.sat} got it right{q.unanswered > 0 && `, ${q.unanswered} left it`}</small>
            <div className="text"><MathText text={q.text} /></div>
            {image && <img src={`data:${image.type};base64,${image.base64}`} alt="Picture for this question" />}
            {q.options.map((o) => <div key={o.label} className={o.right ? 'right' : ''}><b>{o.label}</b> <MathText text={o.text} /> ({o.chosen}){o.right && ' ✓'}</div>)}
          </li>;
        })}
      </ol>
      {!all && data.questions.length > 10 && <button onClick={() => setAll(true)}>Show all {data.questions.length}</button>}
    </>
  );
}
