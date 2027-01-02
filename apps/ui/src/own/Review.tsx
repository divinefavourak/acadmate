import { useEffect, useState } from 'react';
import MathText from '@/app/components/MathText';
import { api, messageOf } from '../api';
import { usePictures } from '../student/pictures';
import { QuestionText } from '../student/QuestionText';
import { Brand, Notice, clock, many } from '../ui';
import { Bars } from './Home';
import { Why } from './Study';
import { percent, type AskedQuestion, type Part, type Told } from './types';

type Row = AskedQuestion & Told & { topic: string | null; year: number | null; chosen: string | null };
interface Done { title: string; kind: string; result: { score: number; correct: number; incorrect: number; unanswered: number; subjects: Part[]; topics: Part[] }; usedMs: number; questions: Row[] }
const SHOW = { wrong: 'Wrong or skipped', all: 'All', right: 'Right' };

export function Review({ id, onExit }: { id: string; onExit: () => void }) {
  const [paper, setPaper] = useState<Done | null>(null);
  const [trouble, setTrouble] = useState('');
  useEffect(() => { api<Done>('GET', `/student/exams/${id}/review`).then(setPaper, (err) => setTrouble(messageOf(err))); }, [id]);
  if (!paper) return <main className="centre"><Brand /><h1>{trouble ? 'This can’t open' : 'Marking…'}</h1>{trouble && <><Notice>{trouble}</Notice><button data-back onClick={onExit}>Back</button></>}</main>;
  return <Answers id={id} paper={paper} onExit={onExit} />;
}

function Answers({ id, paper, onExit }: { id: string; paper: Done; onExit: () => void }) {
  const { result: r, questions } = paper;
  const right = (q: Row) => q.chosen === q.right;
  const [show, setShow] = useState<keyof typeof SHOW>(r.correct === questions.length ? 'all' : 'wrong');
  const [subject, setSubject] = useState('');
  const pictures = usePictures(questions, '', `/student/exams/${id}`, '');
  const list = questions.map((q, i) => ({ q, n: i + 1 })).filter(({ q }) => (!subject || q.subject.id === subject) && (show === 'all' || right(q) === (show === 'right')));
  const subjects = [...new Map(questions.map((q) => [q.subject.id, q.subject.name]))];
  const weak = r.topics.filter((t) => t.total > 1 && t.correct < t.total).sort((a, b) => percent(a) - percent(b)).slice(0, 8);
  return (
    <div className="page">
      <header className="bar"><Brand /><span className="who">{paper.title}</span><button data-back className="main" onClick={onExit}>Done</button></header>
      <main className="wide">
        <section className="score">
          <strong>{Math.round(r.score)}%</strong>
          <p>{many(r.correct, 'right answer')}, {r.incorrect} wrong{r.unanswered > 0 && `, ${r.unanswered} skipped`}. Time used: {clock(paper.usedMs)}.</p>
        </section>
        <div className="split">
          <section className="stack">
            <div className="title">
              <div className="tabs" role="group" aria-label="Which answers">{(Object.keys(SHOW) as (keyof typeof SHOW)[]).map((k) => <button key={k} className={show === k ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{SHOW[k]}</button>)}</div>
              {subjects.length > 1 && <div className="inline"><select aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">All subjects</option>{subjects.map(([x, name]) => <option key={x} value={x}>{name}</option>)}</select></div>}
            </div>
            {!list.length && <p>Nothing here.</p>}
            <ol className="own">
              {list.map(({ q, n }) => (
                <li key={q.id}>
                  <small>Question {n}, {q.subject.name}{q.topic && `, ${q.topic}`}{q.year && `, ${q.year}`}</small>
                  <QuestionText text={q.text} picture={pictures[q.id]} hasPicture={!!q.image} />
                  <ul className="marked">
                    {q.options.map((o) => (
                      <li key={o.id} className={o.id === q.right ? 'right' : o.id === q.chosen ? 'wrong' : ''}><b>{o.label}</b> <span><MathText text={o.text} /></span>{o.id === q.right ? <em>{right(q) ? 'Your answer, right' : 'Right answer'}</em> : o.id === q.chosen && <em>Your answer</em>}</li>
                    ))}
                  </ul>
                  {!q.chosen && <small className="warn">You skipped this one.</small>}
                  <Why told={q} />
                </li>
              ))}
            </ol>
          </section>
          <div className="stack">
            {r.subjects.length > 1 && <section className="panel"><h2>By subject</h2><Bars parts={r.subjects} /></section>}
            {weak.length > 0 && <section className="panel"><h2>Topics to work on</h2><Bars parts={weak} /></section>}
          </div>
        </div>
      </main>
    </div>
  );
}
