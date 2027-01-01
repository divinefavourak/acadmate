import { useCallback, useEffect, useRef, useState } from 'react';
import { api, codeOf, OFFLINE } from '../api';

type Answers = Record<string, string | null>;

/**
 * Saves each answer as it is picked. What the main PC hasn't confirmed is also
 * kept on this PC, so a dropped network, a reload or a crash loses nothing.
 */
export function useAnswers(key: string, path: string, token: string, start: { answers: Answers; rev: number }) {
  const [answers, setAnswers] = useState<Answers>(() => ({ ...start.answers, ...read(key) }));
  const waiting = useRef<Answers>(read(key));
  const rev = useRef(start.rev);
  const sending = useRef<Promise<void> | null>(null);
  const [unsaved, setUnsaved] = useState(Object.keys(waiting.current).length);
  const [refused, setRefused] = useState(false);

  const flush = useCallback((): Promise<void> => {
    if (sending.current) return sending.current;
    const go = async () => {
      while (Object.keys(waiting.current).length) {
        const batch = { ...waiting.current };
        try {
          await api('POST', `${path}/answers`, { token, body: { rev: ++rev.current, answers: batch } });
        } catch (err) {
          setRefused(codeOf(err) !== OFFLINE);
          return;
        }
        setRefused(false);
        // Anything changed while that was on its way stays, and goes next time round.
        for (const [q, o] of Object.entries(batch)) if (waiting.current[q] === o) delete waiting.current[q];
        write(key, waiting.current);
        setUnsaved(Object.keys(waiting.current).length);
      }
    };
    sending.current = go().finally(() => { sending.current = null; });
    return sending.current;
  }, [key, path, token]);

  useEffect(() => {
    void flush();
    const timer = setInterval(() => void flush(), 2000);
    return () => clearInterval(timer);
  }, [flush]);

  const choose = useCallback((questionId: string, optionId: string) => {
    setAnswers((a) => ({ ...a, [questionId]: optionId }));
    waiting.current[questionId] = optionId;
    write(key, waiting.current);
    setUnsaved(Object.keys(waiting.current).length);
    void flush();
  }, [flush, key]);

  /** True once everything has reached the main PC. */
  const settle = useCallback(async () => {
    await flush();
    await flush();
    return !Object.keys(waiting.current).length;
  }, [flush]);

  return { answers, choose, unsaved, refused, settle };
}

function read(key: string): Answers {
  try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; } catch { return {}; }
}
function write(key: string, value: Answers): void {
  try {
    if (Object.keys(value).length) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    // Storage is full or blocked. The copy in memory still gets sent.
  }
}
