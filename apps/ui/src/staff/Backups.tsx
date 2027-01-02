import { useEffect, useRef, useState } from 'react';
import { ApiError, api, upload } from '../api';
import { Dialog, Field, Form, Notice, many, useAction } from '../ui';
import type { StaffMe } from './Staff';

export interface BackupsView {
  folder: string | null;
  sameDrive: boolean;
  last: number | null;
  lastOutside: number | null;
  late: boolean;
  working: boolean;
  problem: string;
}

/** The server takes these only from the main computer itself. */
export const AT_MAIN_PC = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const when = (at: number) => new Date(at).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Shown above every page, because nobody opens the School page just to look. */
export function BackupWarning({ backups }: { backups: BackupsView }) {
  if (backups.problem) return <Notice>{backups.problem}</Notice>;
  if (backups.late) return <Notice>There has been no backup outside this computer for a week. Plug in your backup drive, then press Back up now on the School page.</Notice>;
  return null;
}

export function BackupsPanel({ me, backups, refresh, onRestored }: { me: StaffMe; backups: BackupsView; refresh: () => void; onRestored: (message: string) => void }) {
  const action = useAction();
  const [restoring, setRestoring] = useState(false);
  const [open, setOpen] = useState<'folder' | 'restore' | null>(null);
  const { folder, last, lastOutside } = backups;
  const backUp = () => action.run(async () => {
    try { await api('POST', '/backups/now', { token: me.token, timeout: 300_000 }); } finally { refresh(); }
  });
  return (
    <section className="panel">
      <h2>Backups</h2>
      {folder ? (
        <>
          <p>Saved every day and after each exam to <b>{folder}</b></p>
          {backups.sameDrive && <Notice kind="info">That folder looks like it is on this computer’s own drive. If this computer breaks, the backups go too. A USB drive is safer.</Notice>}
          <p>{lastOutside ? `Last saved there on ${when(lastOutside)}.` : 'Nothing saved there yet.'}</p>
        </>
      ) : (
        <>
          <Notice kind="info">Choose a USB drive or a folder on another computer. Until then, backups stay on this computer and are lost if it breaks.</Notice>
          {last && <p>Last saved on this computer on {when(last)}.</p>}
        </>
      )}
      {action.error && !backups.problem && <Notice>{action.error}</Notice>}
      <div className="row">
        <button className={folder ? 'main' : ''} disabled={action.busy || backups.working} onClick={backUp}>{action.busy || backups.working ? 'Backing up…' : 'Back up now'}</button>
        {AT_MAIN_PC && <button className={folder ? '' : 'main'} onClick={() => setOpen('folder')}>{folder ? 'Change folder' : 'Choose folder'}</button>}
        {AT_MAIN_PC && <button onClick={() => setOpen('restore')}>Restore…</button>}
      </div>
      <p><small>{AT_MAIN_PC ? 'Backups open only with your licence key, so keep a copy of it away from this computer.' : 'To choose the folder or restore a backup, use the main computer.'}</small></p>
      {open === 'folder' && <FolderDialog me={me} folder={folder} onClose={() => { setOpen(null); refresh(); }} />}
      {open === 'restore' && (
        <Dialog title="Restore a backup" onClose={() => !restoring && setOpen(null)}>
          <Notice>This replaces all students, exams and results on this computer with the ones in the backup. Anything added since then goes.</Notice>
          <RestoreForm token={me.token} onRestored={onRestored} onBusy={setRestoring} />
          <div className="row"><button disabled={restoring} onClick={() => setOpen(null)}>Cancel</button></div>
        </Dialog>
      )}
    </section>
  );
}

function FolderDialog({ me, folder, onClose }: { me: StaffMe; folder: string | null; onClose: () => void }) {
  const action = useAction();
  const box = useRef<HTMLDivElement>(null);
  const pick = window.acadmatePc?.pickFolder;
  return (
    <Dialog title="Where should backups go?" onClose={onClose}>
      <div ref={box}>
        <Form button="Save and back up" busy={action.busy} error={action.error} onSubmit={(d) => action.run(async () => { await api('POST', '/backups/folder', { token: me.token, body: { folder: d.folder }, timeout: 300_000 }); onClose(); })}>
          <Field label="Folder" name="folder" required maxLength={250} defaultValue={folder ?? ''} placeholder="E:\Acadmate backups" spellCheck={false} autoComplete="off" hint="Keep the drive plugged in. If it is out, backups wait on this computer until it is back." />
          {pick && <p><button type="button" onClick={() => void pick().then((chosen) => { const input = box.current?.querySelector('input'); if (chosen && input) input.value = chosen; })}>Browse…</button></p>}
        </Form>
      </div>
      <div className="row"><button disabled={action.busy} onClick={onClose}>Cancel</button></div>
    </Dialog>
  );
}

/** Also on the first screen of a new computer, where there is nobody to sign in yet. */
export function RestoreForm({ token, onRestored, onBusy }: { token?: string; onRestored: (message: string) => void; onBusy?: (busy: boolean) => void }) {
  const action = useAction();
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => { onBusy?.(action.busy); }, [action.busy]);
  return (
    <Form
      button="Restore" busy={action.busy} error={action.error}
      onSubmit={(d) => action.run(async () => {
        if (!file) throw new ApiError('no-file', 'Choose the backup file first.');
        const { notice } = await upload<{ notice: string }>('/restore', file, { token, licenceKey: d.key });
        onRestored(`Your backup is restored. Sign in with the username and password you used then.${notice ? ` One more thing: ${notice}` : ''}`);
      })}
    >
      <label className="field"><span>Backup file</span><input type="file" accept=".acadmate" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} /><small>{file ? `${file.name}, ${many(Math.max(1, Math.round(file.size / 1024)), 'KB').replace('KBs', 'KB')}` : 'Its name starts with Acadmate and has the date. Pick the newest.'}</small></label>
      <Field label="Licence key" name="key" required maxLength={60} autoComplete="off" spellCheck={false} hint="The key your school had when the backup was made" />
    </Form>
  );
}
