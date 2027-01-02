import { useEffect, useRef, useState } from 'react';
import MathText from '@/app/components/MathText';
import { api } from '../api';
import { Dialog, Field, Form, Notice, many, useAction, usePoll } from '../ui';
import { readSheet, saveSheet } from './excel';
import { shrink, type Picture } from './picture';
import { BLANK_SHEET, LETTERS, questionsFrom, readPaper, type Draft, type Found } from './read-questions';
import type { StaffMe } from './Staff';

export interface SetSummary { id: string; title: string; subject: string; owner: string; questions: number; unanswered: number }
interface Question extends Draft { id: string; pictured: boolean }
interface OneSet { id: string; title: string; subject: string; questions: Question[] }

export function Questions({ me, onOut }: { me: StaffMe; onOut: () => void }) {
  const [at, setAt] = useState('');
  const sets = usePoll(() => api<SetSummary[]>('GET', '/sets', { token: me.token }), 15_000, onOut);
  const [making, setMaking] = useState(false);
  const make = useAction();
  if (at) return <SetPage key={at} id={at} me={me} onBack={() => { setAt(''); sets.refresh(); }} />;
  return (
    <>
      <div className="title"><h1>Your own questions</h1><button className="main" onClick={() => setMaking(true)}>New set</button></div>
      <p className="lead">{me.role === 'admin' ? 'You can see every teacher’s questions. Teachers see only their own.' : 'Only you and the admins can see these.'}</p>
      {sets.error && <Notice>{sets.error}</Notice>}
      {sets.data && !sets.data.length && <p>No questions yet. Make a set for each test, then paste it from Word, import it from Excel, or type it.</p>}
      <ul className="cards">
        {sets.data?.map((s) => (
          <li key={s.id}>
            <div><b>{s.title}</b><small>{s.subject}, {many(s.questions, 'question')}{me.role === 'admin' && `, by ${s.owner}`}</small></div>
            {s.unanswered > 0 && <span className="tag waiting">{many(s.unanswered, 'answer')} missing</span>}
            <button onClick={() => setAt(s.id)}>Open</button>
          </li>
        ))}
      </ul>
      {making && (
        <Dialog title="New set of questions" onClose={() => setMaking(false)}>
          <Form button="Create" busy={make.busy} error={make.error} onSubmit={(d) => make.run(async () => { const { id } = await api<{ id: string }>('POST', '/sets', { token: me.token, body: d }); setMaking(false); setAt(id); })}>
            <Field label="Title" name="title" required maxLength={120} placeholder="SS3 Physics, second term test" autoFocus />
            <Field label="Subject" name="subject" required maxLength={60} placeholder="Physics" hint="Students and results show this" />
          </Form>
        </Dialog>
      )}
    </>
  );
}

function SetPage({ id, me, onBack }: { id: string; me: StaffMe; onBack: () => void }) {
  const set = usePoll(() => api<OneSet>('GET', `/sets/${id}`, { token: me.token }), 30_000);
  const action = useAction();
  const [open, setOpen] = useState<'import' | 'rename' | 'remove' | { edit: Question | null } | { drop: Question } | null>(null);
  /** Goes up with each save, so a changed picture is fetched again. */
  const [saves, setSaves] = useState(0);
  const close = () => { action.setError(''); setOpen(null); };
  const send = (path: string, body?: object, then = close) => action.run(async () => { await api('POST', path, { token: me.token, body, timeout: 30_000 }); then(); setSaves((n) => n + 1); set.refresh(); });
  const s = set.data;
  if (!s) return <><button className="quiet" onClick={onBack}>All questions</button>{set.error ? <Notice>{set.error}</Notice> : <p className="lead">One moment…</p>}</>;
  const missing = s.questions.filter((q) => q.right === null).length;
  return (
    <>
      <button className="quiet" onClick={onBack}>All questions</button>
      <div className="title"><h1>{s.title}</h1><div className="row"><button onClick={() => setOpen('rename')}>Rename</button><button className="stop" onClick={() => setOpen('remove')}>Delete set</button></div></div>
      <p className="lead">{s.subject}, {many(s.questions.length, 'question')}</p>
      <div className="row"><button className="main" onClick={() => setOpen({ edit: null })}>Add a question</button><button onClick={() => setOpen('import')}>Paste or import many</button></div>
      {action.error && !open && <Notice>{action.error}</Notice>}
      {missing > 0 && <Notice kind="info">{many(missing, 'question')} {missing === 1 ? 'has' : 'have'} no right answer yet. Click the right option on {missing === 1 ? 'it' : 'each'}.</Notice>}
      <ol className="own">
        {s.questions.map((q, n) => (
          <li key={q.id} className={q.right === null ? 'unanswered' : ''}>
            <div className="text"><b>{n + 1}.</b> <MathText text={q.text} /></div>
            {q.pictured && <Stored path={`/questions/${q.id}/picture`} me={me} saves={saves} />}
            <div className="picks" role="group" aria-label={`Right answer to question ${n + 1}`}>
              {q.options.map((o, i) => <button key={i} className={q.right === i ? 'on' : ''} aria-pressed={q.right === i} disabled={action.busy} onClick={() => q.right !== i && send(`/questions/${q.id}`, { text: q.text, options: q.options, right: i })}><b>{LETTERS[i]}</b><span><MathText text={o} /></span></button>)}
            </div>
            <div className="row"><button onClick={() => setOpen({ edit: q })}>Edit</button><button onClick={() => setOpen({ drop: q })}>Delete</button></div>
          </li>
        ))}
      </ol>
      {!s.questions.length && <p>Nothing here yet.</p>}

      {open === 'rename' && (
        <Dialog title="Rename" onClose={close}>
          <Form button="Save" busy={action.busy} error={action.error} onSubmit={(d) => send(`/sets/${id}`, d)}>
            <Field label="Title" name="title" required maxLength={120} defaultValue={s.title} /><Field label="Subject" name="subject" required maxLength={60} defaultValue={s.subject} />
          </Form>
        </Dialog>
      )}
      {open === 'remove' && <Sure title={`Delete ${s.title}?`} text={`All ${many(s.questions.length, 'question')} in it go too. Exams already made from them keep their own copy.`} button="Delete set" action={action} onNo={close} onYes={() => send(`/sets/${id}/remove`, undefined, onBack)} />}
      {open && typeof open === 'object' && 'drop' in open && <Sure title="Delete this question?" text="Exams already made from it keep their own copy." button="Delete" action={action} onNo={close} onYes={() => send(`/questions/${open.drop.id}/remove`)} />}
      {open && typeof open === 'object' && 'edit' in open && <Editor key={open.edit?.id ?? `new${s.questions.length}`} question={open.edit} me={me} action={action} onClose={close} onSave={(q, another) => send(open.edit ? `/questions/${open.edit.id}` : `/sets/${id}/questions`, open.edit ? q : { questions: [q] }, another ? () => action.setError('') : close)} />}
      {open === 'import' && <Import action={action} onClose={close} onAdd={(questions) => send(`/sets/${id}/questions`, { questions })} />}
    </>
  );
}

type Action = ReturnType<typeof useAction>;
const Sure = ({ title, text, button, action, onNo, onYes }: { title: string; text: string; button: string; action: Action; onNo: () => void; onYes: () => void }) => (
  <Dialog title={title} onClose={onNo}><p>{text}</p>{action.error && <Notice>{action.error}</Notice>}<div className="row"><button autoFocus onClick={onNo}>Cancel</button><button className="stop" disabled={action.busy} onClick={onYes}>{button}</button></div></Dialog>
);

const MATHS: [label: string, name: string, code: string][] = [['x²', 'Power', '$x^{2}$'], ['x₁', 'Lower number', '$x_{1}$'], ['a⁄b', 'Fraction', '$\\frac{a}{b}$'], ['√', 'Square root', '$\\sqrt{x}$'], ['×', 'Times', '×'], ['÷', 'Divide', '÷'], ['°', 'Degrees', '°'], ['π', 'Pi', 'π'], ['θ', 'Theta', 'θ'], ['≤', 'Less than or equal', '≤'], ['→', 'Arrow', '→']];

/** A saved picture, fetched when it is about to be seen. */
export function Stored({ path, me, saves = 0 }: { path: string; me: StaffMe; saves?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [picture, setPicture] = useState<Picture | null>(null);
  useEffect(() => {
    const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) setNear(true); }, { rootMargin: '400px' });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let stop = false;
    api<{ picture: Picture | null }>('GET', path, { token: me.token }).then((r) => !stop && setPicture(r.picture), () => {});
    return () => { stop = true; };
  }, [near, path, saves]);
  return <div ref={box} className="stored">{picture && <img src={`data:${picture.type};base64,${picture.base64}`} alt="Picture for this question" />}</div>;
}

function Editor({ question, me, action, onClose, onSave }: { question: Question | null; me: StaffMe; action: Action; onClose: () => void; onSave: (q: Draft & { image?: Picture | null }, another: boolean) => void }) {
  const [text, setText] = useState(question?.text ?? '');
  const [options, setOptions] = useState(question?.options ?? ['', '', '', '']);
  const [right, setRight] = useState<number | null>(question?.right ?? null);
  const [image, setImage] = useState<Picture | null | undefined>(undefined);
  const [shrinking, setShrinking] = useState(false);
  const [problem, setProblem] = useState('');
  const last = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const kept = image === undefined && !!question?.pictured;
  const write = (at: number | 'text', value: string) => (at === 'text' ? setText(value) : setOptions((all) => all.map((o, i) => (i === at ? value : o))));
  // Puts the sign where the person was typing.
  const insert = (code: string) => {
    const box = last.current;
    if (!box) return;
    const from = box.selectionStart ?? box.value.length;
    const value = box.value.slice(0, from) + code + box.value.slice(box.selectionEnd ?? from);
    write(box.name === 'text' ? 'text' : Number(box.name), value);
    requestAnimationFrame(() => { box.focus(); box.setSelectionRange(from + code.length, from + code.length); });
  };
  const save = (another: boolean) => {
    const full = [...options];
    while (full.length > 2 && !full[full.length - 1].trim()) full.pop();
    if (!text.trim()) return setProblem('Write the question first.');
    if (full.some((o) => !o.trim())) return setProblem('Fill in every option, or remove the empty ones from the end.');
    if (right !== null && right >= full.length) return setProblem('The option marked right is empty. Fill it in, or mark another.');
    setProblem('');
    onSave({ text, options: full, right, image }, another);
  };
  const focus = { onFocus: (e: React.FocusEvent<HTMLTextAreaElement | HTMLInputElement>) => { last.current = e.target; } };
  return (
    <Dialog title={question ? 'Edit question' : 'New question'} onClose={onClose} wide>
      <div className="signs" role="group" aria-label="Maths signs">{MATHS.map(([label, name, code]) => <button key={name} type="button" title={name} aria-label={name} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(code)}>{label}</button>)}</div>
      <label className="field"><span>Question</span><textarea name="text" rows={4} value={text} maxLength={6000} autoFocus {...focus} onChange={(e) => setText(e.target.value)} /></label>
      <div className="edits">
        {options.map((o, i) => (
          <div key={i}><input type="radio" name="right" aria-label={`Option ${LETTERS[i]} is right`} checked={right === i} onChange={() => setRight(i)} /><b>{LETTERS[i]}</b><input name={String(i)} aria-label={`Option ${LETTERS[i]}`} value={o} maxLength={1000} autoComplete="off" {...focus} onChange={(e) => write(i, e.target.value)} /></div>
        ))}
        <small>Mark the right answer with the circle beside it. You can save without one, but it’s needed before the exam is made.</small>
      </div>
      <div className="row start">
        {options.length < LETTERS.length && <button type="button" onClick={() => setOptions([...options, ''])}>Add option {LETTERS[options.length]}</button>}
        {options.length > 2 && <button type="button" onClick={() => setOptions(options.slice(0, -1))}>Remove option {LETTERS[options.length - 1]}</button>}
        <label className="button">{image || kept ? 'Change picture' : 'Add picture'}<input type="file" className="hide" accept="image/*" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; setShrinking(true); try { setImage(await shrink(file)); setProblem(''); } catch { setProblem('That picture can’t be used. Choose a PNG or JPEG.'); } setShrinking(false); }} /></label>
        {(image || kept) && <button type="button" onClick={() => setImage(null)}>Remove picture</button>}
      </div>
      {(text.trim() || image || kept) && (
        <div className="preview"><small>How students see it</small><div className="text"><MathText text={text} /></div>
          {image && <img src={`data:${image.type};base64,${image.base64}`} alt="Picture for this question" />}
          {kept && <Stored path={`/questions/${question!.id}/picture`} me={me} />}
          {options.map((o, i) => o.trim() && <div key={i}><b>{LETTERS[i]}</b> <MathText text={o} /></div>)}</div>
      )}
      {(problem || action.error) && <Notice>{problem || action.error}</Notice>}
      <div className="row"><button onClick={onClose}>Cancel</button>{!question && <button disabled={action.busy || shrinking} onClick={() => save(true)}>Save and add another</button>}<button className="main" disabled={action.busy || shrinking} onClick={() => save(false)}>{shrinking ? 'Adding picture…' : 'Save'}</button></div>
    </Dialog>
  );
}

function Import({ action, onClose, onAdd }: { action: Action; onClose: () => void; onAdd: (questions: Draft[]) => void }) {
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState('');
  const show = (read: () => Found) => {
    setFailed('');
    try {
      const next = read();
      setFound(next);
      if (!next.questions.length) setFailed(next.problems[0] ?? 'No questions found. Number each question, and put A, B, C, D before the options.');
    } catch (err) { setFound(null); setFailed(err instanceof Error ? err.message : 'That could not be read.'); }
  };
  const missing = found?.questions.filter((q) => q.right === null).length ?? 0;
  const good = found && found.questions.length > 0;
  return (
    <Dialog title="Paste or import questions" onClose={onClose} wide>
      <label className="field"><span>Paste from Word</span>
        <textarea rows={good ? 4 : 9} spellCheck={false} placeholder={'1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nC. Kano\nD. Ibadan\nAnswer: B'} onChange={(e) => { const { value } = e.target; if (value.trim()) show(() => readPaper(value)); else { setFound(null); setFailed(''); } }} />
        <small>Answers can be under each question or in a list at the end. Pictures and Word equations don’t come with a paste, so add those after.</small></label>
      <div className="row start">
        <label className="button">Or choose an Excel file<input type="file" className="hide" accept=".xlsx,.xlsm,.csv" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; const data = new Uint8Array(await file.arrayBuffer()); show(() => questionsFrom(readSheet(data))); }} /></label>
        <button type="button" className="quiet" onClick={() => saveSheet('Acadmate questions', BLANK_SHEET)}>Save a blank sheet to fill in</button>
      </div>
      {good && (
        <>
          <Notice kind={found.problems.length ? 'bad' : 'good'}>{many(found.questions.length, 'question')} found. {found.problems.length ? `${found.problems.slice(0, 4).join(' ')}${found.problems.length > 4 ? ` And ${found.problems.length - 4} more.` : ''} Correct these, then try again.` : missing ? `${missing} ${missing === 1 ? 'has' : 'have'} no answer. You can choose ${missing === 1 ? 'it' : 'them'} after adding.` : 'Each has an answer. Check a few below.'}</Notice>
          <ol className="own small">{found.questions.map((q, n) => <li key={n}><div className="text"><b>{n + 1}.</b> <MathText text={q.text} /></div>{q.options.map((o, i) => <div key={i} className={q.right === i ? 'right' : ''}><b>{LETTERS[i]}</b> <MathText text={o} />{q.right === i && ' ✓'}</div>)}</li>)}</ol>
        </>
      )}
      {(failed || action.error) && <Notice>{failed || action.error}</Notice>}
      <div className="row"><button onClick={onClose}>Cancel</button><button className="main" disabled={!good || found.problems.length > 0 || action.busy} onClick={() => onAdd(found!.questions)}>{good ? `Add ${many(found.questions.length, 'question')}` : 'Add'}</button></div>
    </Dialog>
  );
}
