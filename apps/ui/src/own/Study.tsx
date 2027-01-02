import { useEffect, useRef, useState } from 'react';
import MathText from '@/app/components/MathText';
import { api, messageOf } from '../api';
import { Calculator } from '../student/Calculator';
import { usePictures } from '../student/pictures';
import { QuestionText } from '../student/QuestionText';
import { Brand, Notice, useAction } from '../ui';
import type { AskedQuestion, Told } from './types';

interface Paper { title: string; questions: AskedQuestion[]; answers: Record<string, string>; told: Told[] }

/** One question at a time, with the answer straight after. */
export function Study({ id, onExit, onDone }: { id: string; onExit: () => void; onDone: () => void }) {
  const [paper, setPaper] = useState<Paper | null>(null);
  const [trouble, setTrouble] = useState('');
  useEffect(() => { api<Paper>('GET', `/student/exams/${id}/paper`).then(setPaper, (err) => setTrouble(messageOf(err))); }, [id]);
  if (!paper) return <main className="centre"><Brand /><h1>{trouble ? 'This can’t open' : 'Getting your questions…'}</h1>{trouble && <><Notice>{trouble}</Notice><button data-back onClick={onExit}>Back</button></>}</main>;
  return <Asking id={id} paper={paper} onExit={onExit} onDone={onDone} />;
}

function Asking({ id, paper, onExit, onDone }: { id: string; paper: Paper; onExit: () => void; onDone: () => void }) {
  const path = `/student/exams/${id}`;
  const { questions } = paper;
  const [answers, setAnswers] = useState(paper.answers);
  const [told, setTold] = useState<Record<string, Told | undefined>>(() => Object.fromEntries(paper.told.map((t) => [t.id, t])));
  const [at, setAt] = useState(() => Math.max(0, questions.findIndex((q) => !paper.answers[q.id])));
  const [calculator, setCalculator] = useState(false);
  const { busy, error, run, setError } = useAction();
  const q = questions[at];
  const now = told[q.id];
  const mine = answers[q.id];
  const last = at === questions.length - 1;
  const done = Object.keys(told).length;
  const right = Object.values(told).filter((t) => t && answers[t.id] === t.right).length;
  const picture = usePictures(questions, q.id, path, '')[q.id];
  const sheet = useRef<HTMLElement>(null);
  const go = (n: number) => { setError(''); setAt(Math.min(questions.length - 1, Math.max(0, n))); };
  useEffect(() => { sheet.current?.scrollTo(0, 0); }, [at]);

  const choose = (optionId: string) => run(async () => {
    if (now) return;
    const t = await api<Told & { chosen: string }>('POST', `${path}/tell`, { body: { questionId: q.id, optionId } });
    setAnswers((a) => ({ ...a, [q.id]: t.chosen }));
    setTold((all) => ({ ...all, [q.id]: t }));
  });
  const finish = () => run(async () => { await api('POST', `${path}/submit`); onDone(); });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || calculator) return;
      const k = e.key.toLowerCase();
      const option = !now && q.options.find((o) => o.label.toLowerCase() === k);
      if (option) void choose(option.id);
      else if (k === 'n' || k === 'arrowright') go(at + 1);
      else if (k === 'p' || k === 'arrowleft') go(at - 1);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  return (
    <div className="exam">
      <header className="bar">
        <Brand />
        <span className="who">{paper.title}</span>
        <span>{right} right of {done}</span>
        <button data-back disabled={busy} onClick={onExit}>Save and leave</button>
      </header>
      <main className="sheet" ref={sheet}>
        <section className="question">
          <h1>Question {at + 1}<small> of {questions.length}</small></h1>
          <QuestionText text={q.text} picture={picture} hasPicture={!!q.image} texts={questions.map((x) => x.text)} index={at} />
        </section>
        <fieldset className="options" disabled={busy}>
          <legend>{now ? (mine === now.right ? 'You got it right' : 'Not this time') : 'Choose one answer'}</legend>
          {q.options.map((o) => (
            <label key={o.id} className={now ? (o.id === now.right ? 'right' : o.id === mine ? 'wrong' : 'rest') : ''}>
              <input type="radio" name={q.id} checked={mine === o.id} disabled={!!now} onChange={() => choose(o.id)} />
              <b>{o.label}</b>
              <span><MathText text={o.text} /></span>
              {now && (o.id === now.right ? <em>Right answer</em> : o.id === mine && <em>Your answer</em>)}
            </label>
          ))}
        </fieldset>
        <div role="status">{now && <Why told={now} />}</div>
        {error && <Notice>{error}</Notice>}
      </main>
      <footer>
        <button disabled={at === 0} onClick={() => go(at - 1)}>Previous</button>
        <button onClick={() => setCalculator(true)}>Calculator</button>
        {done > 0 && !last && <button disabled={busy} onClick={finish}>Finish now</button>}
        {last ? <button className="main" disabled={busy || !done} onClick={finish}>Finish</button> : <button className="main" onClick={() => go(at + 1)}>{now ? 'Next' : 'Skip'}</button>}
      </footer>
      {calculator && <Calculator onClose={() => setCalculator(false)} />}
    </div>
  );
}

export function Why({ told }: { told: Told }) {
  return told.explanation ? <div className="why"><b>Why</b><div><MathText text={told.explanation} /></div></div> : null;
}
