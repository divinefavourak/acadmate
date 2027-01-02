import { api } from '../api';
import { Field, Form, Notice, many, useAction, usePoll } from '../ui';
import { BackupsPanel, type BackupsView } from './Backups';
import type { StaffMe } from './Staff';
import { UpdatesPanel, type UpdatesView } from './Updates';

export interface LicenceView {
  status: 'none' | 'active' | 'grace' | 'ended' | 'not-started' | 'wrong-pc' | 'stopped';
  stopped: string;
  school: string | null;
  computers: number;
  endsAt: string | null;
  graceEndsAt: string | null;
  updatedAt: number | null;
  updating: boolean;
  progress: { subject: string; done: number; total: number } | null;
  problem: string;
}
export interface MainPc { licence: LicenceView | null; addresses: string[] }

const day = (when: string | number) => new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** Shown above every staff page when something about the licence needs doing. */
export function LicenceWarning({ licence, admin }: { licence: LicenceView; admin: boolean }) {
  const { status } = licence;
  if (status === 'active') return null;
  const text = {
    none: admin ? 'Enter your licence key on the School page to get your questions.' : 'This school is not activated yet. An admin does that on the School page.',
    grace: `Your licence ended on ${day(licence.endsAt!)}. Renew it before ${day(licence.graceEndsAt!)} to keep starting exams.`,
    ended: 'Your licence has ended, so no new exam can start. Your results are still here. Renew it, then press Update on the School page.',
    'not-started': 'This computer’s date is earlier than your licence. Correct the date, or connect to the internet and press Update on the School page.',
    'wrong-pc': 'This licence belongs to another computer. Ask Acadmate to move it here, then enter your key on the School page.',
    stopped: `${licence.stopped} Your results are still here.`,
  }[status];
  return <Notice kind={status === 'none' || status === 'grace' ? 'info' : 'bad'}>{text}</Notice>;
}

export function SchoolPage({ me, pc, error, refresh, backups, refreshBackups, onRestored }: {
  me: StaffMe; pc: MainPc | null; error: string; refresh: () => void; backups: BackupsView | null; refreshBackups: () => void; onRestored: (message: string) => void;
}) {
  const action = useAction();
  const subjects = usePoll(() => api<{ id: string; name: string; questions: number }[]>('GET', '/subjects', { token: me.token }), 5000);
  const updates = usePoll(() => api<UpdatesView | null>('GET', '/updates', { token: me.token }), 2000);
  if (!pc) return error ? <Notice>{error}</Notice> : <p className="lead">One moment…</p>;
  const l = pc.licence;
  const needsKey = l && ['none', 'wrong-pc', 'stopped'].includes(l.status);
  const send = (path: string, body?: object) => action.run(async () => { await api('POST', path, { token: me.token, body, timeout: 45_000 }); refresh(); });
  return (
    <>
      <h1>{l?.school ?? 'School'}</h1>
      {l && !needsKey && <p className="lead">Licence for {many(l.computers, 'computer')}, until {day(l.endsAt!)}</p>}
      <div className="split">
        <div className="stack">
          <h2>Questions on this computer</h2>
          {l?.updating && <Notice kind="info">{l.progress ? `Downloading ${l.progress.subject}, ${l.progress.done + 1} of ${l.progress.total}. You can keep working.` : 'Checking for new questions…'}</Notice>}
          {l?.problem && <Notice>{l.problem}</Notice>}
          {subjects.data?.length ? (
            <table><thead><tr><th>Subject</th><th>Questions</th></tr></thead><tbody>{[...subjects.data].sort((a, b) => a.name.localeCompare(b.name)).map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.questions.toLocaleString('en-GB')}</td></tr>)}</tbody></table>
          ) : subjects.data && !l?.updating && <p>No questions yet. They download after you enter your licence key.</p>}
          {l && !needsKey && (
            <div className="row">
              <button className="main" disabled={l.updating || action.busy} onClick={() => send('/licence/update')}>Update</button>
              <span>{l.updatedAt ? `Last updated ${day(l.updatedAt)}. ` : ''}Needs internet.</span>
            </div>
          )}
          {!needsKey && action.error && <Notice>{action.error}</Notice>}
        </div>
        <div className="stack">
          {needsKey && (
            <section className="panel">
              <h2>Activate</h2>
              <Form button="Activate" busy={action.busy} error={action.error} onSubmit={(d) => send('/licence/activate', { key: d.key })}>
                <Field label="Licence key" name="key" required maxLength={60} autoComplete="off" spellCheck={false} hint="From Acadmate. This computer needs internet for this once." />
              </Form>
            </section>
          )}
          {backups && <BackupsPanel me={me} backups={backups} refresh={refreshBackups} onRestored={onRestored} />}
          {updates.data && <UpdatesPanel me={me} updates={updates.data} addresses={pc.addresses} refresh={updates.refresh} />}
          <section className="panel">
            <h2>Student computers</h2>
            <p>Open Acadmate on each one and choose <b>Student computer</b>. It finds this computer by itself.</p>
            {pc.addresses.length > 0 && <><p>On a computer with Windows 7 or 8, open a browser, type this, and follow the steps:</p>{pc.addresses.map((a) => <p className="address" key={a}>{a.replace('http://', '')}/setup</p>)}<p><small>Students can close the exam window on these computers, so keep an eye on them.</small></p></>}
            {!pc.addresses.length && <Notice>This computer is not on a network, so student computers can’t reach it.</Notice>}
          </section>
        </div>
      </div>
    </>
  );
}
