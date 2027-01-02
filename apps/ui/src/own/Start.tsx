import { useEffect, useState } from 'react';
import { api, messageOf } from '../api';
import { Notice, many, useAction } from '../ui';
import type { AttemptRow, OwnView, SubjectChoices } from './types';

const COUNTS = [10, 20, 40, 60, 100];
type Kind = AttemptRow['kind'];

export function Start({ view: v, onStarted }: { view: OwnView; onStarted: (id: string, kind: Kind) => void }) {
  const { busy, error, run, setError } = useAction();
  const [kind, setKind] = useState<Kind>('study');
  const ready = v.subjects.filter((s) => s.ready);
  const english = ready.find((s) => s.english);
  const others = ready.filter((s) => !s.english);
  const [three, setThree] = useState<string[]>([]);
  const [wanted, setSubject] = useState('');
  const subjectId = ready.some((s) => s.id === wanted) ? wanted : ready[0].id;
  const [choices, setChoices] = useState<SubjectChoices | null>(null);
  const [trouble, setTrouble] = useState('');
  const [exam, setExam] = useState('');
  const [topicId, setTopic] = useState('');
  const [year, setYear] = useState('');
  const [count, setCount] = useState(20);
  // An update can change the topics without changing how many questions there are.
  const packId = ready.find((s) => s.id === subjectId)?.packId;
  useEffect(() => {
    let stop = false;
    setChoices(null);
    setTrouble('');
    setTopic('');
    setYear('');
    api<SubjectChoices>('GET', `/own/subject/${subjectId}`).then((c) => !stop && setChoices(c), (err) => !stop && setTrouble(messageOf(err)));
    return () => { stop = true; };
  }, [subjectId, packId]);
  const from = choices?.exams.find((e) => e.exam === exam) ?? choices?.exams[0];
  const chosen = three.filter((id) => others.some((s) => s.id === id));
  const start = () => run(async () => {
    const body = kind === 'mock' ? { kind, subjectIds: chosen } : { kind, subjectId, exam: from?.exam, topicId, year, count };
    const r = await api<{ id: string; kind: Kind }>('POST', '/own/start', { body });
    onStarted(r.id, r.kind);
  });
  const pick = (next: Kind) => { setKind(next); setError(''); };
  const missing = kind !== 'mock' ? '' : v.status === 'free' ? 'Full mock exams are part of Premium. Timed practice works on the Free plan.' : !english ? 'Download Use of English first. Every JAMB mock has it.' : others.length < 3 ? 'Download at least three subjects besides English.' : '';
  return (
    <section className="panel">
      <h1>Practise</h1>
      <div className="tabs" role="group" aria-label="How to practise">
        <button className={kind === 'study' ? 'on' : ''} aria-pressed={kind === 'study'} onClick={() => pick('study')}>Study</button>
        <button className={kind === 'timed' ? 'on' : ''} aria-pressed={kind === 'timed'} onClick={() => pick('timed')}>Timed practice</button>
        <button className={kind === 'mock' ? 'on' : ''} aria-pressed={kind === 'mock'} onClick={() => pick('mock')}>JAMB mock</button>
      </div>
      <p className="lead">{kind === 'study' ? 'No clock. See the right answer and why after each question.' : kind === 'timed' ? 'One subject at exam speed, 45 seconds a question. Answers show at the end.' : 'English and three subjects in two hours, as in the real exam.'}</p>
      {missing ? <Notice kind="info">{missing}</Notice> : kind === 'mock' ? (
        <fieldset className="choices">
          <legend>Your three subjects ({chosen.length} of 3)</legend>
          {others.map((s) => (
            <label key={s.id}><input type="checkbox" checked={chosen.includes(s.id)} disabled={!chosen.includes(s.id) && chosen.length === 3} onChange={() => setThree(chosen.includes(s.id) ? chosen.filter((x) => x !== s.id) : [...chosen, s.id])} /><span>{s.name}</span></label>
          ))}
        </fieldset>
      ) : (
        <div className="thirds">
          <label className="field"><span>Subject</span><select value={subjectId} onChange={(e) => setSubject(e.target.value)}>{ready.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {choices && choices.exams.length > 1 && <label className="field"><span>Exam</span><select value={from?.exam} onChange={(e) => { setExam(e.target.value); setTopic(''); setYear(''); }}>{choices.exams.map((e) => <option key={e.exam}>{e.exam}</option>)}</select></label>}
          {from && from.topics.length > 0 && <label className="field"><span>Topic</span><select value={topicId} onChange={(e) => setTopic(e.target.value)}><option value="">All topics</option>{from.topics.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.questions})</option>)}</select></label>}
          {from && from.years.length > 0 && <label className="field"><span>Year</span><select value={year} onChange={(e) => setYear(e.target.value)}><option value="">All years</option>{from.years.map((y) => <option key={y.year} value={y.year}>{y.year} ({y.questions})</option>)}</select></label>}
          <label className="field"><span>Questions</span><select value={count} onChange={(e) => setCount(Number(e.target.value))}>{COUNTS.map((n) => <option key={n} value={n}>Up to {n}</option>)}</select></label>
        </div>
      )}
      {(error || trouble) && <Notice>{error || trouble}</Notice>}
      {!missing && <button className="main" disabled={busy || (kind === 'mock' ? chosen.length !== 3 : !from)} onClick={start}>{busy ? 'Getting your paper…' : kind === 'mock' ? 'Start the mock' : 'Start'}</button>}
      {kind !== 'mock' && choices && !choices.exams.length && <Notice kind="info">{choices.name} has no questions to practise yet.</Notice>}
      {from && kind !== 'mock' && <p><small>{many(from.questions, `${from.exam} question`)} in this subject.</small></p>}
    </section>
  );
}
