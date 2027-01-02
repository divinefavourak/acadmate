import { useEffect, useState } from 'react';
import { api, device } from '../api';
import { ExamScreen } from '../student/Exam';
import { Brand, Notice, useAction, usePoll } from '../ui';
import { Home } from './Home';
import { Review } from './Review';
import { Study } from './Study';
import type { OwnView } from './types';

type Page = { at: 'home' } | { at: 'paper' | 'study' | 'review'; id: string };

/** Practice on a student's own computer. */
export function Own() {
  const [page, setPage] = useState<Page>({ at: 'home' });
  const view = usePoll(() => api<OwnView>('GET', '/own'), page.at === 'home' ? 1500 : 30_000);
  const home = () => { setPage({ at: 'home' }); view.refresh(); };
  const v = view.data;
  const unlinked = v?.status === 'none';
  useEffect(() => { if (unlinked) setPage({ at: 'home' }); }, [unlinked]);
  if (!v) return <main className="centre"><Brand /><h1>One moment…</h1>{view.error && <Notice>{view.error}</Notice>}</main>;
  // First, as the website can remove this computer while a paper is open.
  if (unlinked) return <Link view={v} refresh={view.refresh} />;
  if (page.at === 'paper') {
    return <ExamScreen id={page.id} me={{ token: '', name: v.name ?? '', admissionNo: 'own' }} own onLost={home} onExit={home} onLeave={() => setPage({ at: 'review', id: page.id })} />;
  }
  if (page.at === 'study') return <Study id={page.id} onExit={home} onDone={() => setPage({ at: 'review', id: page.id })} />;
  if (page.at === 'review') return <Review id={page.id} onExit={home} />;
  return <Home view={v} refresh={view.refresh} open={(id, kind, done) => setPage({ at: done ? 'review' : kind === 'study' ? 'study' : 'paper', id })} />;
}

function Link({ view: v, refresh }: { view: OwnView; refresh: () => void }) {
  const { busy, error, run } = useAction();
  const pc = window.acadmatePc;
  const send = (path: string) => run(async () => { await api('POST', path, { timeout: 45_000 }); refresh(); });
  return (
    <main className="door">
      <section className="welcome">
        <Brand light />
        <h1>Practise without internet</h1>
        <p>Link this {device()} to your Acadmate account once. Then download your subjects and practise anywhere.</p>
      </section>
      <section className="panel stack">
        {v.waiting ? (
          <>
            <h2>This {device()} is linked</h2>
            {v.updating ? <p role="status">Getting your account…</p> : <p>Your account has not loaded yet. Connect to the internet, then try again.</p>}
            {(error || v.problem) && <Notice>{error || v.problem}</Notice>}
            {!v.updating && <button className="main" disabled={busy} onClick={() => send('/own/update')}>Try again</button>}
          </>
        ) : v.link ? (
          <>
            <h2>Type this code on the website</h2>
            <p className="code">{v.link.code}</p>
            <ol className="steps">
              <li>{device() === 'phone' ? 'On this phone or any other device' : 'On your phone or this computer'}, open <b>acadmate.com.ng/link</b></li>
              <li>Sign in, then type the code.</li>
            </ol>
            <p role="status"><small>This page moves on by itself. A code lasts 10 minutes.</small></p>
            <div className="row">
              {pc?.openLink && <button onClick={() => pc.openLink!()}>Open the website here</button>}
              <button disabled={busy} onClick={() => send('/own/link')}>Get a new code</button>
            </div>
            {error && <Notice>{error}</Notice>}
          </>
        ) : (
          <>
            <h2>Link your account</h2>
            <p>You need internet for this, and an Acadmate account. Your password is never typed here.</p>
            {(error || v.problem) && <Notice>{error || v.problem}</Notice>}
            <button className="main" disabled={busy} onClick={() => send('/own/link')}>{busy ? 'Please wait…' : 'Show my code'}</button>
            {pc?.startOver && <p><button className="quiet" onClick={() => pc.startOver!()}>This is a school computer</button></p>}
          </>
        )}
      </section>
    </main>
  );
}
