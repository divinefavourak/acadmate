import { useEffect, useState } from 'react';
import { api, device } from '../api';
import { UpdatesPanel, type UpdatesView } from '../staff/Updates';
import { Brand, Notice, clock, many, useAction, usePoll } from '../ui';
import { Start } from './Start';
import { percent, type AttemptRow, type OwnView, type Part } from './types';

const KINDS = { mock: 'Mock', timed: 'Timed', study: 'Study' };
const SHOWN = 8;
const day = (at: number | string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const size = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${Math.round(bytes / 1_000_000)} MB`);

export function Home({ view: v, refresh, open }: { view: OwnView; refresh: () => void; open: (id: string, kind: AttemptRow['kind'], done: boolean) => void }) {
  const { busy, error, run } = useAction();
  const updates = usePoll(() => api<UpdatesView | null>('GET', '/updates'), 3000);
  const [all, setAll] = useState(false);
  const going = v.attempts.filter((a) => a.submittedAt === null);
  const done = v.attempts.filter((a) => a.submittedAt !== null);
  const ready = v.subjects.filter((s) => s.ready);
  const update = () => run(async () => { await api('POST', '/own/update'); refresh(); });
  return (
    <div className="page">
      <header className="bar">
        <Brand />
        <span className="who">{v.name}</span>
        <span className="tag">{v.status === 'premium' ? (v.premiumUntil ? `Premium until ${day(v.premiumUntil)}` : 'Premium') : v.status === 'free' ? 'Free' : 'Needs internet'}</span>
        <button disabled={busy || v.updating} onClick={update}>{v.updating ? 'Updating…' : 'Update subjects'}</button>
      </header>
      <main className="wide">
        {v.status === 'go-online' && <Notice kind="info">Connect to the internet and press Update subjects to keep practising. The app checks your account every 30 days. Your results are safe.</Notice>}
        {(error || v.problem) && <Notice>{error || v.problem}</Notice>}
        {going.length > 0 && v.status !== 'go-online' && (
          <ul className="cards" aria-label="Not finished">
            {going.map((a) => (
              <li key={a.id}>
                <div><b>{a.title}</b><small>{KINDS[a.kind]}, {many(a.questions, 'question')}{a.limitMs !== null && `, ${clock(a.limitMs - a.usedMs)} left`}</small></div>
                <button className="main" onClick={() => open(a.id, a.kind, false)}>Carry on</button>
              </li>
            ))}
          </ul>
        )}
        <div className="split">
          <div className="stack">
            {ready.length > 0
              ? <Start view={v} onStarted={(id, kind) => open(id, kind, false)} />
              : v.status !== 'go-online' && <section className="panel"><h1>Choose your subjects</h1><p>Pick the ones you want on this {device()} and download them. After that you can practise without internet.</p></section>}
            {done.length > 0 && (
              <section className="panel">
                <h2>Results</h2>
                <div className="scroll">
                  <table>
                    <thead><tr><th>Paper</th><th>Date</th><th>Score</th><th><span className="hide">Open</span></th></tr></thead>
                    <tbody>{(all ? done : done.slice(0, SHOWN)).map((a) => (
                      <tr key={a.id}><td>{a.title}<small>{KINDS[a.kind]}</small></td><td>{day(a.submittedAt!)}</td><td><b>{Math.round(a.score ?? 0)}%</b></td><td className="acts"><button aria-label={`See answers for ${a.title}, ${day(a.submittedAt!)}`} onClick={() => open(a.id, a.kind, true)}>See answers</button></td></tr>
                    ))}</tbody>
                  </table>
                </div>
                <p><small>{v.unsent ? `${many(v.unsent, 'result')} will go to your account on the website when you are online.` : 'These are in your account on the website too.'}</small></p>
                {!all && done.length > SHOWN && <p><button className="quiet" onClick={() => setAll(true)}>Show all {done.length}</button></p>}
              </section>
            )}
          </div>
          <div className="stack">
            <Subjects view={v} refresh={refresh} />
            {v.strengths.length > 0 && <section className="panel"><h2>How you are doing</h2><Bars parts={v.strengths} /></section>}
            {v.weakTopics.length > 0 && <section className="panel"><h2>Work on these topics</h2><Bars parts={v.weakTopics} /></section>}
            {updates.data && <UpdatesPanel own me={{ token: '' }} updates={updates.data} addresses={[]} refresh={updates.refresh} />}
          </div>
        </div>
      </main>
    </div>
  );
}

export function Bars({ parts }: { parts: Part[] }) {
  return <>{parts.map((p, i) => <div className="bar-row" key={i}><span>{p.name}</span><span>{percent(p)}%<small className="hide">, {p.correct} of {p.total}</small></span><i><u style={{ width: `${percent(p)}%` }} /></i></div>)}</>;
}

function Subjects({ view: v, refresh }: { view: OwnView; refresh: () => void }) {
  const { busy, error, run } = useAction();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [looking, setLooking] = useState(false);
  const ready = v.subjects.filter((s) => s.ready);
  const rest = v.subjects.filter((s) => !s.ready);
  const choosing = looking || !ready.length;
  useEffect(() => { if (v.updating) setPicked(new Set()); }, [v.updating]);
  const toggle = (id: string) => setPicked((p) => { const next = new Set(p); if (!next.delete(id)) next.add(id); return next; });
  const chosen = rest.filter((s) => picked.has(s.id));
  return (
    <section className="panel">
      <h2>On this {device()}</h2>
      {ready.map((s) => <p className="between" key={s.id}><span>{s.name}</span><small>{many(s.questions, 'question')}{s.newer && ', update ready'}</small></p>)}
      {v.progress && (
        <div className="bar-row" role="progressbar" aria-valuemin={0} aria-valuemax={v.progress.total} aria-valuenow={v.progress.done} aria-label="Download">
          <span>Downloading {v.progress.subject}</span><span>{v.progress.done + 1} of {v.progress.total}</span><i><u style={{ width: `${(v.progress.done / v.progress.total) * 100}%` }} /></i>
        </div>
      )}
      {!v.progress && !v.updating && choosing && rest.length > 0 && (
        <>
          <fieldset className="choices one"><legend>Add subjects</legend>{rest.map((s) => (
            <label key={s.id}><input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} /><span>{s.name}<small>{many(s.questions, 'question')}, {size(s.size)}</small></span></label>
          ))}</fieldset>
          {error && <Notice>{error}</Notice>}
          <button className="main" disabled={busy || !chosen.length} onClick={() => run(async () => { await api('POST', '/own/subjects', { body: { ids: chosen.map((s) => s.id) } }); setLooking(false); refresh(); })}>Download{chosen.length > 0 && ` ${many(chosen.length, 'subject')} (${size(chosen.reduce((n, s) => n + s.size, 0))})`}</button>
        </>
      )}
      {!choosing && !v.updating && rest.length > 0 && <p><button onClick={() => setLooking(true)}>Add subjects</button></p>}
      {!v.subjects.length && !v.updating && <p>There are no subjects to download yet. Press Update subjects to look again.</p>}
      {v.status === 'free' && <p><small>The Free plan has a few questions for each subject. Premium has all of them, and full mock exams.</small></p>}
    </section>
  );
}
