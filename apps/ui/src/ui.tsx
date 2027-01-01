import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { codeOf, messageOf } from './api';

export function Brand({ light = false }: { light?: boolean }) {
  return (
    <span className="brand">
      <img src={light ? '/mark-dark.svg' : '/mark.svg'} alt="" width="34" height="34" />
      Acadmate
    </span>
  );
}

export function Notice({ kind = 'bad', children }: { kind?: 'bad' | 'good' | 'info'; children: ReactNode }) {
  return <p className={`notice ${kind}`} role={kind === 'bad' ? 'alert' : 'status'}>{children}</p>;
}

export function Field(props: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const { label, hint, ...input } = props;
  return (
    <label className="field">
      <span>{label}</span>
      <input {...input} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** Runs one action at a time and keeps its error for the screen. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
      return true;
    } catch (err) {
      setError(messageOf(err));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

export function Form({ onSubmit, children, button, busy, error }: { onSubmit: (data: Record<string, string>) => void; children: ReactNode; button: string; busy: boolean; error: string }) {
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onSubmit(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>);
  };
  return (
    <form onSubmit={send}>
      {children}
      {error && <Notice>{error}</Notice>}
      <button className="main" disabled={busy}>{busy ? 'Please wait…' : button}</button>
    </form>
  );
}

/** Asks again every `ms`. Keeps the last answer on screen when a request fails. */
export function usePoll<T>(ask: () => Promise<T>, ms: number, onSignedOut?: () => void) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);
  const latest = useRef({ ask, onSignedOut });
  latest.current = { ask, onSignedOut };
  useEffect(() => {
    let stop = false;
    let timer = 0;
    const go = async () => {
      try {
        const next = await latest.current.ask();
        if (!stop) { setData(next); setError(''); }
      } catch (err) {
        if (stop) return;
        if (codeOf(err) === 'sign-in' && latest.current.onSignedOut) return latest.current.onSignedOut();
        setError(messageOf(err));
      }
      if (!stop) timer = window.setTimeout(go, ms);
    };
    void go();
    return () => { stop = true; clearTimeout(timer); };
  }, [ms, turn]);
  return { data, error, refresh: useCallback(() => setTurn((n) => n + 1), []) };
}

export function Dialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose?: () => void; wide?: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} className={wide ? 'wide' : ''} onCancel={(e) => { e.preventDefault(); onClose?.(); }} aria-label={title}>
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}
export const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
