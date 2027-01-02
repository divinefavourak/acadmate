import { useState } from 'react';
import { api } from '../api';
import { Dialog, Notice, useAction } from '../ui';
import { AT_MAIN_PC } from './Backups';
import type { StaffMe } from './Staff';

export interface UpdatesView {
  version: string;
  newer: { version: string; notes: string } | null;
  size: number;
  got: number;
  ready: boolean;
  doing: 'nothing' | 'checking' | 'downloading' | 'installing';
  checkedAt: number | null;
  problem: string;
}

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;

export function UpdatesPanel({ me, own = false, updates: u, addresses, refresh }: { me: Pick<StaffMe, 'token'>; /** A student's own computer. */ own?: boolean; updates: UpdatesView; addresses: string[]; refresh: () => void }) {
  const action = useAction();
  const [asking, setAsking] = useState(false);
  const [closing, setClosing] = useState(false);
  const [checked, setChecked] = useState(false);
  const send = (path: string, timeout = 45_000) => action.run(async () => {
    try { await api('POST', `/updates/${path}`, { token: me.token, timeout }); } finally { refresh(); }
  });
  const busy = action.busy || u.doing !== 'nothing';
  const left = u.got > 0 ? `${mb(u.size - u.got)} left` : mb(u.size);
  return (
    <section className="panel">
      <h2>App version</h2>
      <p>This computer has version {u.version}.{checked && !u.newer && !busy && !action.error && ' There is no newer one.'}</p>
      {u.newer && <Notice kind="info"><b>Version {u.newer.version} is out.</b> {u.newer.notes}</Notice>}
      {u.doing === 'downloading' && (
        <div className="bar-row" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor((u.got / u.size) * 100)} aria-label="Download">
          <span>Downloading. You can keep working.</span><span>{mb(u.got)} of {mb(u.size)}</span><i><u style={{ width: `${(u.got / u.size) * 100}%` }} /></i>
        </div>
      )}
      {(action.error || u.problem) && !asking && <Notice>{action.error || u.problem}</Notice>}
      <div className="row">
        {u.newer && u.ready && AT_MAIN_PC && <button className="main" disabled={busy} onClick={() => setAsking(true)}>Update to {u.newer.version}</button>}
        {u.newer && !u.ready && u.doing !== 'downloading' && <button className="main" disabled={busy} onClick={() => send('download')}>{u.got > 0 ? 'Carry on downloading' : 'Download'} ({left})</button>}
        {u.doing !== 'downloading' && !(u.newer && u.ready) && <button disabled={busy} onClick={() => { setChecked(false); void send('check').then(() => setChecked(true)); }}>{u.doing === 'checking' ? 'Checking…' : 'Check for updates'}</button>}
      </div>
      {u.newer && u.ready && !AT_MAIN_PC && <p>It is downloaded. Install it from this page on the main computer.</p>}
      {u.ready && addresses.length > 0 && <p><small>To install Acadmate on a student computer without internet, open a browser on it and type {addresses.map((a) => `${a.replace('http://', '')}/setup`).join(' or ')}. Not during an exam.</small></p>}
      {!own && !u.ready && !u.newer && u.size > 0 && u.doing !== 'downloading' && <p><small>To install student computers without internet, <button className="quiet" disabled={busy} onClick={() => send('download')}>download the installer here</button> ({left}).</small></p>}
      {asking && u.newer && (
        <Dialog title={`Update to ${u.newer.version}`} onClose={() => !busy && !closing && setAsking(false)}>
          {closing ? <p>Acadmate is closing to update. It opens again by itself in a minute or two. Don’t switch this computer off.</p> : (
            <>
              <p>{own ? 'Acadmate closes, and opens again by itself in a minute or two. Your subjects and results stay.' : 'Acadmate backs up the school, closes, and opens again by itself in a minute or two. Student computers can’t use it until then.'}</p>
              <p>Windows asks for permission. Choose <b>Yes</b>.</p>
              {action.error && <Notice>{action.error}</Notice>}
              <div className="row">
                <button disabled={busy} onClick={() => setAsking(false)}>Not now</button>
                <button className="main" disabled={busy} onClick={() => action.run(async () => { await api('POST', '/updates/install', { token: me.token, timeout: 600_000 }); setClosing(true); })}>{busy ? 'Waiting for Windows…' : 'Update now'}</button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </section>
  );
}
