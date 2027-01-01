export interface Calc {
  now: string;
  before: number | null;
  op: string;
  /** The next digit starts a new number. */
  fresh: boolean;
  /** There is a number to use with `op`. */
  ready: boolean;
}
export const START: Calc = { now: '0', before: null, op: '', fresh: true, ready: false };

const work = (a: number, op: string, b: number) => (op === '+' ? a + b : op === '−' ? a - b : op === '×' ? a * b : a / b);
const show = (n: number) => (Number.isFinite(n) ? String(Number(n.toPrecision(12))) : 'Error');

/** One key on a simple calculator. It works from left to right, like the one in the JAMB exam. */
export function press(s: Calc, key: string): Calc {
  if (key === 'C') return START;
  if (s.now === 'Error') return /^[\d.]$/.test(key) ? press(START, key) : s;
  if (/^[\d.]$/.test(key)) {
    const now = s.fresh ? '' : s.now;
    if ((key === '.' && now.includes('.')) || now.length >= 12) return s;
    return { ...s, now: key === '.' ? `${now || '0'}.` : now === '0' ? key : now + key, fresh: false, ready: true };
  }
  if (key === '⌫') return s.fresh ? s : { ...s, now: s.now.slice(0, -1) || '0' };
  if (key === '√') return { ...s, now: show(Math.sqrt(Number(s.now))), fresh: true, ready: true };
  const total = s.op && s.before !== null && (s.ready || key === '=') ? show(work(s.before, s.op, Number(s.now))) : s.now;
  if (key === '=' || total === 'Error') return { ...START, now: total };
  return { now: total, before: Number(total), op: key, fresh: true, ready: false };
}
