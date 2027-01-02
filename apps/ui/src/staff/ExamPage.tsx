import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { Dialog, Notice, clock, many, useAction, usePoll } from '../ui';
import { saveSheet } from './excel';
import { QuestionResults } from './Reports';
import { PHASE, type ExamSummary, type StaffMe } from './Staff';

interface Row { id: string; name: string; admissionNo: string; status: 'missing' | 'ready' | 'waiting' | 'writing' | 'submitted'; connected: boolean; answered: number; timeLeft: number | null }
type Live = ExamSummary & { students: Row[]; timeLeft: number | null };
interface Mark { id: string; late: { count: number; afterMs: number; status: 'waiting' | 'added' | 'left-out' } | null; name: string; admissionNo: string; class: string; score: number; submittedBy: string; detail: { correct: number; unanswered: number; subjects: { name: string; correct: number; total: number }[] } }
type Ask = { title: string; text: string; button: string; stop?: boolean; step: string; body?: object };

const STATUS = { missing: 'Not here', ready: 'Ready', waiting: 'Waiting to be let in', writing: 'Writing', submitted: 'Submitted' };
const ORDER = { waiting: 0, missing: 1, writing: 2, ready: 3, submitted: 4 };

export function ExamPage({ id, me, onOut, onBack }: { id: string; me: StaffMe; onOut: () => void; onBack: () => void }) {
  const live = usePoll(() => api<Live>('GET', `/exams/${id}/live`, { token: me.token }), 2000, onOut);
  const action = useAction();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [time, setTime] = useState<Row | 'all' | null>(null);
  const exam = live.data;
  const admin = me.role === 'admin';
  const send = (step: string, body?: object) => action.run(async () => {
    await api('POST', `/exams/${id}/${step}`, { token: me.token, body });
    live.refresh();
  });
  if (!exam) return <><button className="quiet" onClick={onBack}>All exams</button>{live.error ? <Notice>{live.error}</Notice> : <p className="lead">One moment…</p>}</>;

  const here = exam.students.filter((s) => s.status !== 'missing');
  const missing = exam.students.length - here.length;
  const scoresOut = exam.released || exam.showResults === 'at-once';
  const open = exam.phase === 'running' || exam.phase === 'paused';
  const rows = [...exam.students].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return (
    <>
      <button className="quiet" onClick={onBack}>All exams</button>
      <div className="title"><h1>{exam.title}</h1><span className={`tag ${exam.phase}`}>{PHASE[exam.phase]}</span></div>
      <p className="lead">{many(exam.questions, 'question')}, {many(exam.minutes, 'minute')}</p>
      {live.error && <Notice>{live.error}</Notice>}
      {action.error && !ask && !time && <Notice>{action.error}</Notice>}

      <section className={`control ${exam.phase}`}>
        {exam.phase === 'prepared' && <Step big="Not open yet" text="Students can’t sign in to this exam until the admin opens sign-in.">
          {admin && <button className="go" disabled={action.busy} onClick={() => send('open')}>Open sign-in</button>}</Step>}
        {exam.phase === 'signin' && <Step big={`${here.length} of ${exam.students.length} ready`} text={missing ? `${many(missing, 'student')} not signed in yet. They can still be let in after you start.` : 'Everyone is here.'}>
          {admin && <button className="go" disabled={action.busy || !here.length} onClick={() => setAsk({ title: 'Start the exam?', text: `${many(here.length, 'student')} will begin together.${missing ? ` ${missing} not here yet will need you to let them in.` : ''}`, button: 'Start exam', step: 'start' })}>Start exam</button>}</Step>}
        {open && <Step big={exam.timeLeft === null ? '' : clock(exam.timeLeft)} text={exam.phase === 'paused' ? 'Paused. Nobody can answer, and nobody loses time.' : `${here.filter((s) => s.status === 'submitted').length} of ${here.length} submitted`}>
          {admin && <>
            {exam.phase === 'paused' ? <button className="go" disabled={action.busy} onClick={() => send('resume')}>Resume exam</button> : <button disabled={action.busy} onClick={() => send('pause')}>Pause</button>}
            <button disabled={action.busy} onClick={() => setTime('all')}>Add time</button>
            <button className="stop" disabled={action.busy} onClick={() => setAsk({ title: 'End the exam for everyone?', text: 'Every script is submitted as it is now. You can’t undo this.', button: 'End exam', stop: true, step: 'end' })}>End exam</button>
          </>}</Step>}
        {exam.phase === 'ended' && <Step big="Finished" text={scoresOut ? 'Students can see their scores.' : 'Students can’t see their scores until an admin releases them.'}>
          {admin && !scoresOut && <button className="go" disabled={action.busy} onClick={() => send('release')}>Release scores</button>}</Step>}
        {!admin && exam.phase !== 'ended' && <p>Only an admin can run this exam.</p>}
      </section>

      {exam.phase === 'ended' ? <Results id={id} title={exam.title} me={me} absent={rows.filter((r) => r.status === 'missing' || r.status === 'waiting')} /> : exam.phase !== 'prepared' && (
        <table>
          <thead><tr><th>Student</th><th>Status</th><th>Answered</th><th>Time left</th>{admin && open && <th><span className="hide">Actions</span></th>}</tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td>{s.name}<small>{s.admissionNo}</small></td>
                <td><span className={`tag ${s.status}`}>{STATUS[s.status]}</span>{!s.connected && (s.status === 'writing' || s.status === 'ready') && <small className="warn">PC not connected</small>}</td>
                <td>{s.status === 'missing' || s.status === 'waiting' ? '' : <span className="meter"><i style={{ width: `${(100 * s.answered) / exam.questions}%` }} /><b>{s.answered} of {exam.questions}</b></span>}</td>
                <td>{s.status === 'writing' && s.timeLeft !== null ? clock(s.timeLeft) : ''}</td>
                {admin && open && <td className="acts">
                  {s.status === 'waiting' && <button className="main" disabled={action.busy} onClick={() => send('admit', { studentId: s.id })}>Let in</button>}
                  {s.status === 'writing' && <>
                    <button disabled={action.busy} onClick={() => setTime(s)}>Add time</button>
                    <button disabled={action.busy} onClick={() => setAsk({ title: `Move ${s.name}?`, text: 'First have them sign in on the new computer. Their answers will open there, and the old computer stops working for them.', button: 'Move', step: 'move', body: { studentId: s.id } })}>Move PC</button>
                    <button disabled={action.busy} onClick={() => setAsk({ title: `Submit for ${s.name}?`, text: 'Their exam ends now. You can’t undo this.', button: 'Submit', stop: true, step: 'submit-for', body: { studentId: s.id } })}>Submit</button>
                  </>}
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {ask && (
        <Dialog title={ask.title} onClose={() => setAsk(null)}>
          <p>{ask.text}</p>
          {action.error && <Notice>{action.error}</Notice>}
          <div className="row"><button autoFocus onClick={() => { action.setError(''); setAsk(null); }}>Cancel</button><button className={ask.stop ? 'stop' : 'main'} disabled={action.busy} onClick={async () => { if (await send(ask.step, ask.body)) setAsk(null); }}>{ask.button}</button></div>
        </Dialog>
      )}
      {time && (
        <Dialog title={time === 'all' ? 'Add time for everyone' : `Add time for ${time.name}`} onClose={() => setTime(null)}>
          <form onSubmit={async (e) => { e.preventDefault(); const minutes = Number(new FormData(e.currentTarget).get('minutes')); if (await send('add-time', { minutes, ...(time === 'all' ? {} : { studentId: time.id }) })) setTime(null); }}>
            <label className="field"><span>Minutes to add</span><input name="minutes" type="number" min={1} max={600} defaultValue={10} required autoFocus /></label>
            {action.error && <Notice>{action.error}</Notice>}
            <div className="row"><button type="button" onClick={() => { action.setError(''); setTime(null); }}>Cancel</button><button className="main" disabled={action.busy}>Add time</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}

const Step = ({ big, text, children }: { big: string; text: string; children: React.ReactNode }) => <><div><strong>{big}</strong><p>{text}</p></div><div className="row">{children}</div></>;

function Results({ id, title, me, absent }: { id: string; title: string; me: StaffMe; absent: Row[] }) {
  const { data, error, refresh } = usePoll(() => api<Mark[]>('GET', `/exams/${id}/results`, { token: me.token }), 5000);
  const action = useAction();
  const decide = (studentId: string, add: boolean) => action.run(async () => { await api('POST', `/exams/${id}/late`, { token: me.token, body: { studentId, add } }); refresh(); });
  if (!data) return error ? <Notice>{error}</Notice> : <p>One moment…</p>;
  const names = [...new Set(data.flatMap((r) => r.detail.subjects.map((s) => s.name)))];
  const average = data.length ? Math.round((data.reduce((n, r) => n + r.score, 0) / data.length) * 10) / 10 : 0;
  const late = data.filter((r) => r.late?.status === 'waiting');
  const sizes = names.map((n) => new Set(data.flatMap((r) => r.detail.subjects.filter((s) => s.name === n).map((s) => s.total))));
  const save = () => saveSheet(`${title} results`, [
    ['Position', 'Student', 'Admission number', 'Class', 'Score (%)', ...names.map((n, i) => (sizes[i].size === 1 ? `${n} (out of ${[...sizes[i]][0]})` : n)), 'Not answered'],
    ...data.map((r) => [place(data, r), r.name, r.admissionNo, r.class, r.score, ...names.map((n) => r.detail.subjects.find((s) => s.name === n)?.correct ?? null), r.detail.unanswered]),
    ...absent.map((s) => [null, s.name, s.admissionNo, 'Did not sit it', ...names.map(() => null), null, null]),
  ]);
  return (
    <>
      {data.length > 0 && <div className="row"><button onClick={save}>Save to Excel</button><button onClick={() => print()}>Print</button></div>}
      {/* Only this is printed, without the buttons and menus around the page. */}
      {createPortal(
        <div className="paper sheet-print">
          <h1>{title}</h1>
          <table><thead><tr><th>Position</th><th>Student</th><th>Admission number</th><th>Class</th><th>Score</th>{names.map((n) => <th key={n}>{n}</th>)}</tr></thead>
            <tbody>{data.map((r) => <tr key={r.id}><td>{place(data, r)}</td><td>{r.name}</td><td>{r.admissionNo}</td><td>{r.class}</td><td>{r.score}%</td>{names.map((n) => { const s = r.detail.subjects.find((x) => x.name === n); return <td key={n}>{s ? `${s.correct}/${s.total}` : ''}</td>; })}</tr>)}</tbody></table>
          {absent.length > 0 && <p>Did not sit it: {absent.map((s) => s.name).join(', ')}</p>}
        </div>, document.body)}
      {late.length > 0 && (
        <section className="late">
          <h2>Answers that arrived late</h2>
          <p>These computers were cut off when the exam ended, and sent their last answers once they were back. They don’t count unless an admin adds them.</p>
          {action.error && <Notice>{action.error}</Notice>}
          {late.map((r) => (
            <div className="row" key={r.id}>
              <span><b>{r.name}</b>: {many(r.late!.count, 'answer')}, {r.late!.afterMs < 60_000 ? 'less than a minute' : many(Math.round(r.late!.afterMs / 60_000), 'minute')} after the end</span>
              {me.role === 'admin' && <><button className="main" disabled={action.busy} onClick={() => decide(r.id, true)}>Add to script</button><button disabled={action.busy} onClick={() => decide(r.id, false)}>Leave out</button></>}
            </div>
          ))}
        </section>
      )}
      {data.length > 0 && <p className="lead">{many(data.length, 'student')} sat it. The average is {average}%, the highest {data[0].score}% and the lowest {data[data.length - 1].score}%.</p>}
      <div className="scroll">
        <table>
          <thead><tr><th>Student</th><th>Class</th><th>Score</th>{names.map((n) => <th key={n}>{n}</th>)}<th>Not answered</th></tr></thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.admissionNo}><td>{r.name}<small>{r.admissionNo}{r.late?.status === 'added' && ', late answers added'}{r.late?.status === 'left-out' && ', late answers left out'}</small></td><td>{r.class}</td><td><b>{r.score}%</b></td>
                {names.map((n) => { const s = r.detail.subjects.find((x) => x.name === n); return <td key={n}>{s ? `${s.correct} of ${s.total}` : ''}</td>; })}<td>{r.detail.unanswered}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.length > 0 && <QuestionResults examId={id} me={me} />}
      {absent.length > 0 && <p><b>Did not sit it:</b> {absent.map((s) => s.name).join(', ')}</p>}
    </>
  );
}

/** Students with the same score share a position. */
const place = (all: Mark[], r: Mark) => all.findIndex((x) => x.score === r.score) + 1;
