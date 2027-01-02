import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { Dialog, Field, Form, Notice, many, useAction, usePoll } from '../ui';
import { ImportStudents } from './Import';
import { readList } from './list';
import type { StaffMe } from './Staff';

interface Klass { id: string; name: string; students: number }
interface Person { id: string; admissionNo: string; name: string }
type Slip = Omit<Person, 'id'> & { pin: string; class?: string };

export function Students({ me, onOut }: { me: StaffMe; onOut: () => void }) {
  const admin = me.role === 'admin';
  const classes = usePoll(() => api<Klass[]>('GET', '/classes', { token: me.token }), 15_000, onOut);
  const [at, setAt] = useState('');
  const [slips, setSlips] = useState<{ title: string; list: Slip[] } | null>(null);
  const [importing, setImporting] = useState(false);
  const add = useAction();
  const [turn, setTurn] = useState(0);
  const klass = classes.data?.find((c) => c.id === at) ?? classes.data?.[0];
  return (
    <>
      <div className="title"><h1>Students</h1>{admin && <button onClick={() => setImporting(true)}>Import from Excel</button>}</div>
      {classes.error && <Notice>{classes.error}</Notice>}
      {classes.data && !classes.data.length && <p className="lead">{admin ? 'Start by adding a class, such as SS3 A, or import your whole list from Excel.' : 'No classes yet. An admin adds them.'}</p>}
      <div className="tabs">
        {classes.data?.map((c) => <button key={c.id} className={c.id === klass?.id ? 'on' : ''} onClick={() => setAt(c.id)}>{c.name} <small>{c.students}</small></button>)}
      </div>
      {admin && (
        <form className="inline" key={turn} onSubmit={(e) => { e.preventDefault(); const name = new FormData(e.currentTarget).get('name'); void add.run(async () => { const { id } = await api<{ id: string }>('POST', '/classes', { token: me.token, body: { name } }); setAt(id); setTurn((n) => n + 1); classes.refresh(); }); }}>
          <input name="name" aria-label="New class" placeholder="New class, such as SS3 A" required maxLength={60} /><button disabled={add.busy}>Add class</button>
        </form>
      )}
      {add.error && <Notice>{add.error}</Notice>}
      {klass && <ClassList key={klass.id + turn} klass={klass} me={me} onSlips={(list) => { setSlips({ title: klass.name, list }); classes.refresh(); }} />}
      {importing && <ImportStudents me={me} className={klass?.name ?? ''} onClose={() => setImporting(false)} onDone={(list) => { setImporting(false); setTurn((n) => n + 1); classes.refresh(); if (list.length) setSlips({ title: 'new students', list }); }} />}
      {slips && <Slips {...slips} onClose={() => setSlips(null)} />}
    </>
  );
}

function ClassList({ klass, me, onSlips }: { klass: Klass; me: StaffMe; onSlips: (list: Slip[]) => void }) {
  const list = usePoll(() => api<Person[]>('GET', `/classes/${klass.id}/students`, { token: me.token }), 30_000);
  const { busy, error, run } = useAction();
  const pin = useAction();
  const [reset, setReset] = useState<Person | null>(null);
  const [turn, setTurn] = useState(0);
  const send = (students: { admissionNo: string; name: string }[]) => api<Slip[]>('POST', `/classes/${klass.id}/students`, { token: me.token, body: { students }, timeout: 300_000 });
  return (
    <div className="split">
      <table>
        <thead><tr><th>Name</th><th>Admission number</th>{me.role === 'admin' && <th><span className="hide">Actions</span></th>}</tr></thead>
        <tbody>
          {list.data?.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.admissionNo}</td>{me.role === 'admin' && <td className="acts"><button onClick={() => setReset(s)}>New PIN</button></td>}</tr>)}
          {list.data && !list.data.length && <tr><td colSpan={3}>No students in {klass.name} yet.</td></tr>}
        </tbody>
      </table>
      {me.role === 'admin' && (
        <section className="panel">
          <h2>Add students to {klass.name}</h2>
          <Form key={turn} button="Add and get PINs" busy={busy} error={error || list.error} onSubmit={(d) => run(async () => { const slips = await send(readList(d.list)); setTurn((n) => n + 1); list.refresh(); onSlips(slips); })}>
            <label className="field"><span>One student on each line</span><textarea name="list" rows={9} required spellCheck={false} placeholder={'SS3/001, Ada Obi\nSS3/002, Bola Ade'} /><small>Or copy the two columns from Excel, admission number first, and paste them here.</small></label>
          </Form>
        </section>
      )}
      {reset && (
        <Dialog title={`New PIN for ${reset.name}?`} onClose={() => setReset(null)}>
          <p>Their old PIN stops working.</p>
          {pin.error && <Notice>{pin.error}</Notice>}
          <div className="row"><button autoFocus onClick={() => setReset(null)}>Cancel</button><button className="main" disabled={pin.busy} onClick={() => pin.run(async () => { const r = await api<{ pin: string }>('POST', `/students/${reset.id}/pin`, { token: me.token }); setReset(null); onSlips([{ ...reset, pin: r.pin }]); })}>Make new PIN</button></div>
        </Dialog>
      )}
    </div>
  );
}

function Slips({ title, list, onClose }: { title: string; list: Slip[]; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const cards = list.map((s) => <div key={s.admissionNo}><b>{s.name}</b>{s.class && <span>{s.class}</span>}<span>Admission number <strong>{s.admissionNo}</strong></span><span>PIN <strong>{s.pin}</strong></span></div>);
  return (
    <Dialog title={`${many(list.length, 'sign-in slip')} for ${title}`} onClose={() => setSure(true)} wide>
      <Notice kind="info">Print these now. PINs are shown only once, but you can always make a new one.</Notice>
      <div className="slips">{cards}</div>
      {/* Printed from outside the dialog, because a dialog prints only its first page. */}
      {createPortal(<div className="slips paper">{cards}</div>, document.body)}
      <div className="row">{sure ? <><span>Have you printed or copied them?</span><button onClick={() => setSure(false)}>Go back</button><button className="stop" onClick={onClose}>Yes, close</button></> : <><button onClick={() => setSure(true)}>Close</button><button className="main" onClick={() => print()}>Print slips</button></>}</div>
    </Dialog>
  );
}
