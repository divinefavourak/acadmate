import { useEffect, useMemo, useRef, useState } from 'react';
import MathText from '@/app/components/MathText';
import { api, device } from '../api';
import { Brand, Dialog, Notice, clock, many, useAction, usePoll } from '../ui';
import { answersKey, sendLast, sendLate, useAnswers } from './answers';
import { subjectsOf } from './subjects';
import { usePictures } from './pictures';
import { QuestionText } from './QuestionText';
import { Calculator } from './Calculator';
import { Result, type Me } from './Student';

declare global { interface Window { acadmatePc?: { lock: (on: boolean) => void; pickFolder?: () => Promise<string>; openLink?: () => void; startOver?: () => void } } }

interface State { title: string; questions: number; minutes: number; phase: string; waiting: boolean; submitted: boolean; thisPc: boolean; handovers: number; late: 'waiting' | 'added' | 'left-out' | null; timeLeft: number | null }
interface Question { id: string; text: string; image: string | null; subject: { id: string; name: string }; options: { id: string; label: string; text: string }[] }
interface Paper { questions: Question[]; answers: Record<string, string | null>; rev: number }

/** `own`: on a student's own computer, where there is no teacher and leaving keeps the paper for later. */
export function ExamScreen({ id, me, own = false, onLost, onExit, onLeave }: { id: string; me: Me; own?: boolean; onLost: () => void; onExit: () => void; onLeave: () => void }) {
  const path = `/student/exams/${id}`;
  const state = usePoll(async () => ({ ...(await api<State>('GET', `${path}/state`, { token: me.token })), at: performance.now() }), 2000, onLost);
  const s = state.data;
  const started = !!s && s.thisPc && !s.waiting && !s.submitted && (s.phase === 'running' || s.phase === 'paused');
  const canFetch = started && s.phase === 'running';
  const [paper, setPaper] = useState<Paper | null>(null);
  const [trouble, setTrouble] = useState('');
  useEffect(() => {
    if (!canFetch || paper) return;
    let stop = false;
    api<Paper>('GET', `${path}/paper`, { token: me.token }).then((p) => !stop && setPaper(p), (err) => !stop && setTrouble(err.message));
    return () => { stop = true; };
  }, [canFetch, paper, s?.at]);
  const handovers = s?.handovers ?? 0;
  const seen = useRef(0);
  useEffect(() => {
    if (!paper || !canFetch || handovers === seen.current) return;
    api<Paper>('GET', `${path}/paper`, { token: me.token }).then((p) => { seen.current = handovers; setPaper(p); }, () => {});
  }, [canFetch, paper, handovers, s?.at]);

  // Moved to another PC: hand over what never left this one. Tries again at each poll until it is taken.
  const moved = s?.thisPc === false;
  useEffect(() => { if (moved) { setPaper(null); void sendLate(id, me.admissionNo, me.token); } }, [moved, s?.at]);

  const over = own && !!s?.submitted;
  const [unsent, setUnsent] = useState(false);
  // Opening the answers ends the chance to save these, so that waits until they are in.
  const finish = () => { setUnsent(false); void sendLast(answersKey(id, me.admissionNo), path).then((done) => (done ? onLeave() : setUnsent(true))); };
  useEffect(() => { if (over) finish(); }, [over]);

  if (unsent) {
    return (
      <Centre>
        <h1>Time is up</h1>
        <Notice>Your last answers aren’t saved yet. Try again now. They can only be added for a minute after the time runs out.</Notice>
        <div className="row"><button className="main" onClick={finish}>Try again</button></div>
      </Centre>
    );
  }

  // Android's back button needs one while the paper loads. In a school, the student waits here.
  const back = own && !over && <div className="row"><button data-back onClick={onExit}>Back</button></div>;
  if (!s || over) return <Centre><h1>One moment…</h1>{state.error && <Notice>{state.error}</Notice>}{back}</Centre>;
  if (s.submitted || s.phase === 'ended') {
    return (
      <Centre>
        <h1>{s.submitted ? 'Your exam is submitted' : 'This exam is over'}</h1>
        {s.submitted && <p className="lead">Well done, {me.name.split(' ')[0]}. Your answers are on the main computer.</p>}
        {s.late === 'waiting' && <Notice kind="info">Some of your answers arrived after time was up, because this computer was cut off. Your teacher will decide whether to count them.</Notice>}
        {s.late === 'added' && <p>Your teacher has counted the answers that arrived late.</p>}
        {s.late === 'left-out' && <p>Your teacher did not count the answers that arrived late.</p>}
        {s.submitted && <Result id={id} token={me.token} />}
        <div className="row"><button className="main" onClick={onLeave}>Finish and sign out</button><button onClick={onExit}>My exams</button></div>
      </Centre>
    );
  }
  if (!s.thisPc) {
    return <Centre><h1>You are signed in on another computer</h1><p className="lead">Raise your hand. When your teacher moves you here, your exam will open with your answers.</p></Centre>;
  }
  if (!paper || !started) {
    return (
      <Centre>
        <h1>{s.title}</h1>
        <p className="name">{me.name}</p>
        <p className="lead">{s.waiting ? 'The exam has started. Wait for your teacher to let you in.' : s.phase === 'signin' ? 'You’re signed in. The exam will open here by itself when your teacher starts it.' : s.phase === 'paused' ? 'The exam is paused. Your answers and your time are safe. Wait for your teacher to continue.' : 'Getting your questions…'}</p>
        <p className="facts">{many(s.questions, 'question')} · {many(s.minutes, 'minute')}</p>
        {(trouble || state.error) && <Notice>{state.error || trouble}</Notice>}
        {back}
      </Centre>
    );
  }
  return <Writing key={id} id={id} me={me} state={s} paper={paper} offline={!!state.error} onSent={state.refresh} onExit={own ? onExit : undefined} />;
}

const Centre = ({ children }: { children: React.ReactNode }) => <main className="centre"><Brand />{children}</main>;

function Writing({ id, me, state, paper, offline, onSent, onExit }: { id: string; me: Me; state: State & { at: number }; paper: Paper; offline: boolean; onSent: () => void; onExit?: () => void }) {
  const path = `/student/exams/${id}`;
  const { answers, choose, unsaved, refused, settle } = useAnswers(answersKey(id, me.admissionNo), path, me.token, paper);
  const [at, setAt] = useState(0);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [calculator, setCalculator] = useState(false);
  const { busy, error, run, setError } = useAction();
  const own = !!onExit;
  const q = paper.questions[at];
  const subjects = useMemo(() => subjectsOf(paper.questions), [paper]);
  const subject = subjects.find((x) => at >= x.from && at < x.to)!;
  const mine = paper.questions.slice(subject.from, subject.to);
  const number = at - subject.from + 1;
  const answered = (x: { from: number; to: number }) => paper.questions.slice(x.from, x.to).filter((y) => answers[y.id]).length;
  /** Where the student was in each subject, to go back there. */
  const places = useRef(new Map<string, number>());
  const openSubject = (x: typeof subject) => { if (x.id !== subject.id) go(places.current.get(x.id) ?? x.from); };
  const paused = state.phase === 'paused';
  const left = useCountdown(state.timeLeft ?? 0, state.at, paused);
  const closed = paused || left <= 0;
  const done = paper.questions.filter((x) => answers[x.id]).length;
  const texts = useMemo(() => mine.map((x) => x.text), [subject]);
  const image = usePictures(paper.questions, q.id, path, me.token)[q.id];
  const go = (n: number) => setAt(Math.min(paper.questions.length - 1, Math.max(0, n)));
  const mark = () => setMarked((m) => { const next = new Set(m); if (!next.delete(q.id)) next.add(q.id); return next; });
  const ask = () => { setError(''); setAsking(true); };
  // In the Windows app, the exam fills the screen until it is handed in.
  useEffect(() => { window.acadmatePc?.lock(true); return () => window.acadmatePc?.lock(false); }, []);
  const main = useRef<HTMLDivElement>(null);
  useEffect(() => { main.current?.scrollTo(0, 0); places.current.set(subject.id, at); }, [at]);
  // On a phone the subjects don't all fit, and Next can move to one out of sight.
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => { tabs.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [subject.id]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || closed || asking || calculator) return;
      const k = e.key.toLowerCase();
      const option = q.options.find((o) => o.label.toLowerCase() === k);
      if (option) choose(q.id, option.id);
      else if (k === 'n' || k === 'arrowright') go(at + 1);
      else if (k === 'p' || k === 'arrowleft') go(at - 1);
      else if (k === 'm') mark();
      else if (k === 's') ask();
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const submit = () => run(async () => {
    if (!(await settle())) throw new Error(own ? 'Some answers aren’t saved yet. Try again in a moment.' : 'Some answers haven’t reached the main computer yet. They are safe on this computer. Keep this page open and try again.');
    await api('POST', `${path}/submit`, { token: me.token });
    onSent();
  });

  return (
    <div className="exam">
      <header className="bar">
        <Brand />
        <span className="who">{me.name}</span>
        <span className={`save ${unsaved || offline ? 'late' : ''}`} role="status">{offline || unsaved ? 'Saving…' : 'All answers saved'}</span>
        <span className={`time ${left < 300_000 ? 'low' : ''}`} role="timer" aria-label="Time left">{clock(left)}</span>
        {onExit && <button data-back disabled={closed || busy} onClick={() => run(async () => { if (!(await settle())) throw new Error('Some answers aren’t saved yet. Try again in a moment.'); onExit(); })}>Save and leave</button>}
        <button className="stop" disabled={closed} onClick={ask}>Submit</button>
      </header>
      {offline && !own && <Notice kind="info">This computer has lost the main computer. Keep answering. Your answers are kept here and will be sent when it comes back.</Notice>}
      {error && !asking && <Notice>{error}</Notice>}
      {refused && !closed && <Notice>{own ? `Your answers aren’t being saved. Check that this ${device()} has space, then close Acadmate and open it again.` : 'The main computer isn’t accepting your answers. Raise your hand.'}</Notice>}
      {offline && own && <Notice>Acadmate has stopped. Close it and open it again. Your answers are safe.</Notice>}
      {subjects.length > 1 && (
        <nav ref={tabs} className="subjects" aria-label="Subjects">
          {subjects.map((x) => <button key={x.id} aria-current={x.id === subject.id ? 'true' : undefined} onClick={() => openSubject(x)}>{x.name}<small>{answered(x)} of {x.to - x.from}<span className="hide"> answered</span></small></button>)}
        </nav>
      )}
      <div className="work">
        <div className="sheet" ref={main}>
          <section className="question">
            <div className="top">
              <span>{q.subject.name}</span>
              <button className={marked.has(q.id) ? 'on' : ''} aria-pressed={marked.has(q.id)} onClick={mark}>{marked.has(q.id) ? 'Marked for review' : 'Mark for review'}</button>
            </div>
            <h1>Question {number}<small> of {mine.length}</small></h1>
            <QuestionText text={q.text} picture={image} hasPicture={!!q.image} texts={texts} index={number - 1} />
          </section>
          <fieldset className="options" disabled={closed}>
            <legend>Choose one answer</legend>
            {q.options.map((o) => (
              <label key={o.id} className={answers[q.id] === o.id ? 'on' : ''}>
                <input type="radio" name={q.id} checked={answers[q.id] === o.id} onChange={() => choose(q.id, o.id)} />
                <b>{o.label}</b>
                <span><MathText text={o.text} /></span>
              </label>
            ))}
          </fieldset>
        </div>
        <aside>
          <h2>{subjects.length > 1 ? subject.name : 'Questions'}</h2>
          <p>{answered(subject)} of {mine.length} answered</p>
          <div className="grid">
            {mine.map((x, i) => (
              <button
                key={x.id} onClick={() => go(subject.from + i)} aria-current={x === q ? 'step' : undefined}
                className={[x === q && 'now', answers[x.id] && 'done', marked.has(x.id) && 'flag'].filter(Boolean).join(' ')}
                aria-label={`Question ${i + 1}, ${answers[x.id] ? 'answered' : 'not answered'}${marked.has(x.id) ? ', marked for review' : ''}`}
              >{i + 1}</button>
            ))}
          </div>
          <p className="keys"><b>Keys:</b> A to D to answer, N next, P previous, M mark, S submit</p>
        </aside>
      </div>
      <footer>
        <button disabled={at === 0} onClick={() => go(at - 1)}>Previous</button>
        <button onClick={() => setCalculator(true)}>Calculator</button>
        <button className="main" disabled={at === paper.questions.length - 1} onClick={() => go(at + 1)}>{number === mine.length && at < paper.questions.length - 1 ? `Next: ${paper.questions[at + 1].subject.name}` : 'Next'}</button>
      </footer>

      {calculator && !closed && <Calculator onClose={() => setCalculator(false)} />}
      {asking && !closed && (
        <Dialog title="Submit your exam?" onClose={() => !busy && setAsking(false)}>
          <p>You can’t change your answers after this.</p>
          <p className="count"><b>{done}</b> answered{done < paper.questions.length && <>, <b className="warn">{paper.questions.length - done}</b> not answered</>}{marked.size > 0 && <>, <b>{marked.size}</b> marked for review</>}</p>
          {subjects.length > 1 && <ul className="left">{subjects.map((x) => <li key={x.id}>{x.name}<b className={answered(x) < x.to - x.from ? 'warn' : ''}>{answered(x)} of {x.to - x.from}</b></li>)}</ul>}
          {error && <Notice>{error}</Notice>}
          <div className="row"><button autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep working</button><button className="stop" disabled={busy} onClick={submit}>{busy ? 'Submitting…' : 'Submit exam'}</button></div>
        </Dialog>
      )}
      {closed && (
        <Dialog title={paused ? 'The exam is paused' : 'Time is up'}>
          <p>{paused ? 'Your answers and your time are safe. Wait for your teacher to continue.' : 'Your answers are being submitted. Stay on this page.'}</p>
        </Dialog>
      )}
    </div>
  );
}

/** Counts down between answers from the main PC, which has the real time. */
function useCountdown(timeLeft: number, at: number, paused: boolean): number {
  const [, draw] = useState(0);
  useEffect(() => { const t = setInterval(() => draw((n) => n + 1), 500); return () => clearInterval(t); }, []);
  return paused ? timeLeft : Math.max(0, timeLeft - (performance.now() - at));
}
