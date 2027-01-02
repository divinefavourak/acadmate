import { useEffect, useState } from 'react';
import { api, messageOf } from '../api';
import { Field, Notice, many, useAction } from '../ui';
import type { SetSummary } from './Questions';
import type { StaffMe } from './Staff';

interface Subject { id: string; code: string; name: string; counts: Record<string, number> }
interface Klass { id: string; name: string; students: number }
/** The most questions one exam can have. */
const MOST = 300;
type Kind = 'own' | 'mock' | 'JAMB' | 'WAEC' | 'NECO';

export function NewExam({ me, onDone, onCancel }: { me: StaffMe; onDone: (id: string) => void; onCancel: () => void }) {
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [sets, setSets] = useState<SetSummary[]>([]);
  const [useSets, setUseSets] = useState<string[]>([]);
  const [howMany, setHowMany] = useState('');
  const [classes, setClasses] = useState<Klass[]>([]);
  const [failed, setFailed] = useState('');
  const [kind, setKind] = useState<Kind>('JAMB');
  const [picked, setPicked] = useState<string[]>([]);
  const [forClasses, setForClasses] = useState<string[]>([]);
  const [count, setCount] = useState(40);
  const { busy, error, run } = useAction();
  useEffect(() => {
    Promise.all([api<Subject[]>('GET', '/subjects', { token: me.token }), api<Klass[]>('GET', '/classes', { token: me.token }), api<SetSummary[]>('GET', '/sets', { token: me.token })])
      .then(([s, c, own]) => { setSubjects(s); setSets(own); setClasses(c); }, (err) => setFailed(messageOf(err)));
  }, [me.token]);

  const exam = kind === 'mock' || kind === 'own' ? 'JAMB' : kind;
  const ownTotal = sets.filter((s) => useSets.includes(s.id)).reduce((n, s) => n + s.questions, 0);
  const ownCount = Math.min(Number(howMany) || ownTotal, ownTotal, MOST);
  const offered = (subjects ?? []).filter((s) => s.counts[exam] && !(kind === 'mock' && s.code === 'ENG')).sort((a, b) => a.name.localeCompare(b.name));
  const chosen = picked.filter((id) => offered.some((s) => s.id === id));
  const total = offered.filter((s) => chosen.includes(s.id)).reduce((n, s) => n + s.counts[exam], 0);
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const save = (form: HTMLFormElement) => run(async () => {
    const d = new FormData(form);
    if (!forClasses.length) throw new Error('Choose at least one class.');
    if (kind === 'own' && !useSets.length) throw new Error('Choose at least one set of questions.');
    if (kind === 'mock' && chosen.length !== 3) throw new Error('Choose 3 subjects. Use of English is added by itself.');
    if (kind !== 'own' && !chosen.length) throw new Error('Choose at least one subject.');
    const minutes = String(d.get('minutes') ?? '').trim();
    const plan = kind === 'own' ? { kind: 'own', setIds: useSets, count: ownCount } : kind === 'mock' ? { kind: 'mock', subjectIds: chosen } : { kind: 'mixed', exam, count, parts: chosen.map((subjectId) => ({ subjectId, weight: 1 })) };
    const { id } = await api<{ id: string }>('POST', '/exams', {
      token: me.token,
      body: { title: d.get('title'), classIds: forClasses, plan, minutes: minutes ? Number(minutes) : undefined, shuffle: d.get('shuffle') === 'on', showResults: d.get('showResults') },
    });
    onDone(id);
  });

  return (
    <>
      <h1>New exam</h1>
      {failed && <Notice>{failed}</Notice>}
      {subjects && !classes.length && <Notice kind="info">Add a class and its students first, then come back here.</Notice>}
      <form className="make" onSubmit={(e) => { e.preventDefault(); void save(e.currentTarget); }}>
        <Field label="Title" name="title" required maxLength={120} placeholder="SS3 second term mock" />
        <Choices label="Who is it for?">
          {classes.map((c) => <Choice key={c.id} on={forClasses.includes(c.id)} onClick={() => setForClasses((l) => flip(l, c.id))} note={many(c.students, 'student')}>{c.name}</Choice>)}
        </Choices>
        <Choices label="What kind of exam?">
          <Choice one on={kind === 'JAMB'} onClick={() => setKind('JAMB')} note="You choose subjects and length">JAMB questions</Choice>
          <Choice one on={kind === 'mock'} onClick={() => setKind('mock')} note="English and 3 subjects, 2 hours">Full JAMB mock</Choice>
          <Choice one on={kind === 'WAEC'} onClick={() => setKind('WAEC')}>WAEC questions</Choice>
          <Choice one on={kind === 'NECO'} onClick={() => setKind('NECO')}>NECO questions</Choice>
          <Choice one on={kind === 'own'} onClick={() => setKind('own')} note="Written by your teachers">Your own questions</Choice>
        </Choices>
        {kind === 'own' ? <Choices label="Which questions?">
          {sets.map((s) => <Choice key={s.id} on={useSets.includes(s.id)} onClick={() => setUseSets((l) => flip(l, s.id))} note={`${s.subject}, ${many(s.questions, 'question')}${s.unanswered ? `, ${many(s.unanswered, 'answer')} missing` : ''}`}>{s.title}</Choice>)}
          {subjects && !sets.length && <p>There are none yet. Add them on the Questions page first.</p>}
        </Choices> : <Choices label={kind === 'mock' ? 'Choose 3 subjects' : 'Subjects'}>
          {offered.map((s) => <Choice key={s.id} on={chosen.includes(s.id)} onClick={() => setPicked((l) => flip(l, s.id))} note={many(s.counts[exam], 'question')}>{s.name}</Choice>)}
          {subjects && !offered.length && <p>There are no {exam} questions on this computer yet.</p>}
        </Choices>}
        <div className="pair">
          {kind === 'own' && <Field label="Number of questions" type="number" min={1} max={300} value={howMany} placeholder={String(Math.min(ownTotal, MOST) || '')} onChange={(e) => setHowMany(e.target.value)} hint={Number(howMany) > ownTotal ? `Only ${ownTotal} available, so the exam will have ${ownTotal}.` : ownTotal > MOST ? `An exam can have up to ${MOST}. Leave empty to pick ${MOST} at random.` : 'Leave empty to use all of them. A smaller number picks at random.'} />}
          {kind !== 'mock' && kind !== 'own' && <Field label="Number of questions" type="number" min={1} max={300} required value={count || ''} onChange={(e) => setCount(Number(e.target.value))} hint={chosen.length ? (total < count ? `Only ${total} available, so the exam will have ${total}.` : `Shared equally between ${many(chosen.length, 'subject')}`) : undefined} />}
          <Field label="Minutes" name="minutes" type="number" min={1} max={600} key={kind} placeholder={String(kind === 'mock' ? 120 : Math.max(5, Math.ceil((kind === 'own' ? ownCount : Math.min(count, total || count)) * 0.75)))} hint="Leave empty for JAMB’s pace" />
        </div>
        <label className="tick"><input type="checkbox" name="shuffle" defaultChecked /><span>Give each student a different order, so neighbours can’t copy</span></label>
        <label className="field"><span>When do students see their scores?</span><select name="showResults" defaultValue="when-released"><option value="when-released">When the admin releases them</option><option value="at-once">As soon as they submit</option></select></label>
        {error && <Notice>{error}</Notice>}
        <div className="row"><button type="button" onClick={onCancel}>Cancel</button><button className="main" disabled={busy || !subjects}>{busy ? 'Creating…' : 'Create exam'}</button></div>
      </form>
    </>
  );
}

const Choices = ({ label, children }: { label: string; children: React.ReactNode }) => <fieldset className="choices"><legend>{label}</legend>{children}</fieldset>;

function Choice({ on, one, note, onClick, children }: { on: boolean; one?: boolean; note?: string; onClick: () => void; children: React.ReactNode }) {
  return <label className={on ? 'on' : ''}><input type={one ? 'radio' : 'checkbox'} checked={on} onChange={onClick} /><span>{children}{note && <small>{note}</small>}</span></label>;
}
