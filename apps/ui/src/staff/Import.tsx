import { useEffect, useState } from 'react';
import { api, messageOf } from '../api';
import { Dialog, Notice, many, useAction } from '../ui';
import { readSheet } from './excel';
import { guessColumns, pickStudents, type Columns } from './list';
import type { StaffMe } from './Staff';

interface Slip { admissionNo: string; name: string; class: string; pin: string }
interface Outcome { added: number; changed: number; same: number; newClasses: string[]; slips: Slip[] }
const NONE = -1;

export function ImportStudents({ me, className, onClose, onDone }: { me: StaffMe; className: string; onClose: () => void; onDone: (slips: Slip[]) => void }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [columns, setColumns] = useState<Columns | null>(null);
  const [into, setInto] = useState(className);
  const [plan, setPlan] = useState<Outcome | null>(null);
  const [failed, setFailed] = useState('');
  const save = useAction();

  const open = async (file?: File) => {
    setRows(null); setPlan(null); setFailed('');
    if (!file) return;
    try {
      const found = readSheet(new Uint8Array(await file.arrayBuffer()));
      if (!found.length) throw new Error('This file is empty.');
      setRows(found);
      setColumns(guessColumns(found));
    } catch (err) { setFailed(messageOf(err)); }
  };
  const list = rows && columns ? pickStudents(rows, columns, into.trim()) : null;
  const ready = list && !list.problems.length && list.students.length ? JSON.stringify(list.students) : '';

  // Asks the main computer what would change, so nothing surprises anyone.
  useEffect(() => {
    setPlan(null); setFailed('');
    if (!ready) return;
    let stop = false;
    const timer = setTimeout(() => {
      api<Outcome>('POST', '/students/import', { token: me.token, body: { students: JSON.parse(ready), check: true }, timeout: 30_000 })
        .then((p) => { if (!stop) setPlan(p); }, (err) => { if (!stop) setFailed(messageOf(err)); });
    }, 300);
    return () => { stop = true; clearTimeout(timer); };
  }, [ready, me.token]);

  const width = rows ? Math.max(...rows.slice(0, 50).map((r) => r.length)) : 0;
  const titles = Array.from({ length: width }, (_, i) => (columns && columns.header >= 0 && rows![columns.header][i]) || `Column ${String.fromCharCode(65 + (i % 26))}`);
  const choose = (label: string, value: number, set: (n: number) => void, none?: string) => (
    <label className="field"><span>{label}</span><select value={value} onChange={(e) => set(Number(e.target.value))}>{none && <option value={NONE}>{none}</option>}{titles.map((t, i) => <option key={i} value={i}>{t}</option>)}</select></label>
  );
  const work = plan && plan.added + plan.changed > 0;
  return (
    <Dialog title="Import students from Excel" onClose={save.busy ? undefined : onClose} wide>
      <label className="field"><span>Excel or CSV file</span><input type="file" accept=".xlsx,.xlsm,.csv,.txt" disabled={save.busy} onChange={(e) => void open(e.target.files?.[0])} /><small>It needs an admission number and a name for each student. A class column is optional.</small></label>
      {rows && columns && list && (
        <>
          <div className="thirds">
            {choose('Admission number', columns.admissionNo, (n) => setColumns({ ...columns, admissionNo: n }))}
            {choose('Name', columns.names[0], (n) => setColumns({ ...columns, names: [n, ...columns.names.slice(1)] }))}
            {choose('More of the name', columns.names[1] ?? NONE, (n) => setColumns({ ...columns, names: [columns.names[0], ...(n === NONE ? [] : [n, ...columns.names.slice(2)])] }), 'None')}
            {columns.names.length > 1 && choose('And more', columns.names[2] ?? NONE, (n) => setColumns({ ...columns, names: [...columns.names.slice(0, 2), ...(n === NONE ? [] : [n])] }), 'None')}
            {choose('Class', columns.class, (n) => setColumns({ ...columns, class: n }), 'Everyone in one class')}
            {columns.class === NONE && <label className="field"><span>Which class?</span><input value={into} maxLength={60} placeholder="SS3 A" onChange={(e) => setInto(e.target.value)} /></label>}
          </div>
          {list.students.length > 0 && (
            <table><thead><tr><th>Admission number</th><th>Name</th><th>Class</th></tr></thead>
              <tbody>{list.students.slice(0, 4).map((s) => <tr key={s.admissionNo}><td>{s.admissionNo}</td><td>{s.name}</td><td>{s.className}</td></tr>)}
                {list.students.length > 4 && <tr><td colSpan={3}>and {(list.students.length - 4).toLocaleString('en-GB')} more</td></tr>}</tbody></table>
          )}
          {list.problems.length > 0 && <Notice>{list.problems.slice(0, 4).join(' ')}{list.problems.length > 4 && ` And ${list.problems.length - 4} more like these.`} Correct the file, then choose it again.</Notice>}
          {!list.problems.length && !list.students.length && <Notice>No students found. Check the columns above.</Notice>}
          {plan && (
            <Notice kind={work ? 'good' : 'info'}>
              {work ? [plan.added && `${many(plan.added, 'new student')}.`, plan.changed && `${many(plan.changed, 'student')} already here will get the name and class in this file and keep ${plan.changed === 1 ? 'the same PIN' : 'their PINs'}.`, plan.same && `${plan.same} already correct.`, plan.newClasses.length && `New ${plan.newClasses.length === 1 ? 'class' : 'classes'}: ${[...plan.newClasses].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', ')}.`].filter(Boolean).join(' ') : 'Everyone in this file is already here. There is nothing to import.'}
            </Notice>
          )}
        </>
      )}
      {(failed || save.error) && <Notice>{failed || save.error}</Notice>}
      <div className="row">
        {save.busy && <span>{plan && plan.added > 200 ? 'Making PINs. This can take a minute…' : 'Making PINs…'}</span>}
        <button disabled={save.busy} onClick={onClose}>Cancel</button>
        <button className="main" disabled={!work || save.busy} onClick={() => save.run(async () => {
          const { slips } = await api<Outcome>('POST', '/students/import', { token: me.token, body: { students: JSON.parse(ready) }, timeout: 600_000 });
          // Class by class, so they can be handed out.
          onDone(slips.sort((a, b) => a.class.localeCompare(b.class, undefined, { numeric: true }) || a.name.localeCompare(b.name, undefined, { numeric: true })));
        })}>Import</button>
      </div>
    </Dialog>
  );
}
