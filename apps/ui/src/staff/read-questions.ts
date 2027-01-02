/** Turns a pasted exam paper, or rows from Excel, into questions. */
export interface Draft { text: string; options: string[]; right: number | null }
export interface Found { questions: Draft[]; /** What to look at, in the teacher's words. */ problems: string[] }

export const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const NUMBERED = /^\s*(?:(?:question|q)\s*)?\(?(\d{1,3})\s*[.):]\s*(?=\S)/i;
/** "3.5 kg" or "10:30", which may also be question 3 or 10 typed without a space. */
const DECIMAL = /^\s*\d{1,3}[.:]\d/;
const ANSWER = /^\s*(?:correct\s+)?(?:answer|ans|key)\b\s*(?:is\b)?\s*[:=.-]?\s*[([]?([A-E])\b[)\]]?\s*[.]?\s*$/i;
/** "Answer: B. newton", "Ans: newton", "Correct option - B". Never part of a question, as students would see it. */
const ANSWER_LINE = /^\s*(?:the\s+)?(?:correct\s+(?:answer|option)|answer|ans)\b\s*(?:is\b)?\s*[:=.-]+\s*(.*)$/i;
const WORKINGS = /^\s*(?:explanations?|solutions?|reasons?|workings?)\b\s*[:.=-]/i;
const ANSWERS_TITLE = /^\s*(?:answers?|answer\s+key|marking\s+(?:guide|scheme)|key|solutions?)\s*:?\s*$/i;
const PAIR = /(\d{1,3})\s*[.):-]?\s*[([]?([A-E])\b[)\]]?/gi;

/**
 * Reads what teachers usually type: numbered questions, options A to E on their own
 * lines or together on one, and the answer as "Answer: B", a * beside the option, or
 * a list at the end.
 */
export function readPaper(text: string): Found {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n');
  const end = lines.findIndex((l, i) => i > 0 && ANSWERS_TITLE.test(l) && lines.slice(i + 1).some((x) => [...x.matchAll(PAIR)].length > 0) && !lines.slice(i + 1).some((x) => startOfOptions(x) >= 0));
  const key = new Map(end < 0 ? [] : [...lines.slice(end + 1).join('\n').matchAll(PAIR)].map((m) => [Number(m[1]), LETTERS.indexOf(m[2].toUpperCase())]));

  const questions: (Draft & { number: number | null; done: boolean })[] = [];
  let before: string[] = [];
  let workings = false;
  const start = (number: number | null, first: string) => {
    questions.push({ number, text: [...before, first].join('\n').trim(), options: [], right: null, done: false });
    before = [];
  };
  for (const raw of lines.slice(0, end < 0 ? undefined : end)) {
    const now = questions[questions.length - 1];
    const answer = raw.match(ANSWER);
    if (answer && now?.options.length) {
      now.right = LETTERS.indexOf(answer[1].toUpperCase());
      now.done = true;
      continue;
    }
    // A number with a decimal starts a question only when it is the next one and the last has its options.
    const number = DECIMAL.test(raw) && !(Number(raw.match(NUMBERED)?.[1]) === (now?.number ?? 0) + 1 && (!now || now.options.length)) ? null : raw.match(NUMBERED);
    const said = now?.options.length ? raw.match(ANSWER_LINE)?.[1].trim() : undefined;
    if (said !== undefined) {
      const right = answerIn(said, now.options);
      if (right >= 0) now.right = right;
      now.done = true;
      continue;
    }
    // How it was worked out runs on to the next number, or to a gap when the paper has no numbers.
    if (now?.options.length && WORKINGS.test(raw)) { now.done = true; workings = true; continue; }
    if (workings && !(now.number === null ? !raw.trim() : number)) continue;
    workings = false;
    const at = startOfOptions(raw, now?.options.length ?? 0);
    // Options on the same line as the question: "1. What is 2+2? A. 3 B. 4".
    const stem = at > 0 ? raw.slice(0, at) : raw;
    if (number && (at !== 0)) start(Number(number[1]), stem.slice(number[0].length));
    else if (at > 0 && now && !now.options.length) now.text += `\n${stem}`;
    if (at >= 0) {
      if (!questions.length || (questions[questions.length - 1].done && !number)) { if (before.some((l) => l.trim())) start(null, ''); else continue; }
      addOptions(questions[questions.length - 1], raw.slice(at));
      continue;
    }
    if (number) continue;
    // A line that isn't an option: more of the question, more of the option, or the next question's introduction.
    if (!now || now.done) before.push(raw);
    else if (!now.options.length) now.text += `\n${raw}`;
    else if (raw.trim()) {
      if (before.length) before.push(raw);
      else if (now.options.length < 4) now.options[now.options.length - 1] += ` ${raw.trim()}`;
      else before.push(raw);
    } else if (now.options.length > 1) before.push(raw);
  }
  for (const [i, q] of questions.entries()) {
    const right = key.get(q.number ?? i + 1);
    if (q.right === null && right !== undefined) q.right = right;
  }
  return review(questions.map((q) => ({ text: q.text.replace(/\n{3,}/g, '\n\n').trim(), options: q.options.map((o) => o.trim()), right: q.right })));
}

/** Which option an answer means: its words, or its letter with or without the words after it. */
function answerIn(said: string, options: string[]): number {
  const same = (s: string) => s.toLowerCase().replace(/[\s.]+/g, ' ').trim();
  const words = options.findIndex((o) => o && same(o) === same(said));
  if (words >= 0) return words;
  const letter = said.match(/^[([]?([A-E])(?:\s*[)\].:,(-]+\s*|\s+|$)(.*)$/i);
  // "A and C" or "a vector" isn't one option. The teacher chooses.
  if (letter && /^(?:(?:and|or|&)\s*)?[([]?[A-E]\b[)\].]?$|^(?:and|or|&)\b/i.test(letter[2])) return -1;
  if (letter && /^[A-E]\s+\w/i.test(said) && same(letter[2]) !== same(options[LETTERS.indexOf(letter[1].toUpperCase())] ?? '')) return -1;
  return letter ? LETTERS.indexOf(letter[1].toUpperCase()) : -1;
}

/** Where the next option begins, or -1. `have` is how many this question has already. */
function startOfOptions(line: string, have = 0): number {
  const m = line.match(/^\s*(\*?)\s*[([]?([A-Ea-e])\s*[.)\]:]\s*/);
  const at = m ? LETTERS.indexOf(m[2].toUpperCase()) : -1;
  if (m && (at === have || at === 0)) return 0;
  // A skipped letter, as in A, B, D. It keeps its place, so the teacher is told which is missing. Not "e.g." or "D. H. Lawrence".
  if (m && have && at > have && !/^\s*[a-e]\.\s*[a-z]\./i.test(line)) return 0;
  // Further along the line, only if A is followed by B, so "Vitamin A. It is" isn't one.
  // The last such A, as in "Vitamin A. helps the eye. A. Yes B. No".
  let found = -1;
  for (const a of line.matchAll(/(?<=^|\s)\*?[([]?A\s*[.)\]]\s*(?=\S)/g)) if (/\s\*?[([]?B\s*[.)\]]\s*\S/.test(line.slice(a.index + a[0].length))) found = a.index;
  return found;
}

function addOptions(q: Draft, line: string): void {
  let rest = line;
  for (;;) {
    const m = rest.match(/^\s*(\*?)\s*[([]?([A-Ea-e])\s*[.)\]:]\s*/);
    if (!m) return;
    const at = LETTERS.indexOf(m[2].toUpperCase());
    rest = rest.slice(m[0].length);
    const next = LETTERS[at + 1];
    const upper = m[2] === m[2].toUpperCase();
    let cut = next ? rest.search(new RegExp(`\\s\\*?\\s*[(\\[]?${upper ? next : next.toLowerCase()}\\s*[.)\\]]\\s*\\S`)) : -1;
    // A skipped letter on the same line, only after a wide gap, so "Vitamin D. " stays whole.
    const later = LETTERS.slice(at + 2).join('');
    if (cut < 0 && later) cut = rest.search(new RegExp(`(?:\\t|\\s{2,})\\*?[(\\[]?[${upper ? later : later.toLowerCase()}]\\s*[.)\\]]\\s*\\S`));
    let text = (cut < 0 ? rest : rest.slice(0, cut)).trim();
    let star = !!m[1];
    // One star at either end marks it. Two are *bold*.
    if (/^\*[^*]+$|^[^*]+\*$/.test(text)) { star = true; text = text.replace('*', '').trim(); }
    if (at === 0 && q.options.length) q.options.length = 0;
    q.options[at] = text;
    if (star) q.right = at;
    if (cut < 0) return;
    rest = rest.slice(cut);
  }
}

/** Columns by their titles: Question, A to E, Answer. */
export function questionsFrom(rows: string[][]): Found {
  const head = rows.findIndex((r) => r.some((c) => /^question/i.test(c)) && r.filter((c) => optionOf(c) >= 0).length >= 2);
  if (head < 0) return { questions: [], problems: ['The first row needs these titles: Question, A, B, C, D, Answer. Save the blank sheet to see how.'] };
  const titles = rows[head];
  const question = titles.findIndex((c) => /^question/i.test(c) && !/\b(no|number)\b/i.test(c));
  const answer = titles.findIndex((c) => /^(correct|answer|ans|key)\b/i.test(c));
  // A missing letter keeps its place, so an answer of B always means the column titled B.
  const columns = LETTERS.map((_, n) => titles.findIndex((c) => optionOf(c) === n));
  return review(
    rows.slice(head + 1).filter((r) => r[question] || columns.some((i) => i >= 0 && r[i])).map((r) => {
      const options = columns.map((i) => (i < 0 ? '' : r[i] ?? ''));
      while (options.length && !options[options.length - 1]) options.pop();
      const said = (r[answer] ?? '').trim();
      const letter = said.match(/^(?:option\s*)?[([]?([A-E])[)\].]?$/i);
      const same = said ? options.findIndex((o) => o.toLowerCase() === said.toLowerCase()) : -1;
      // "A" may be the letter or, rarely, the text of an option. The text wins.
      const right = same >= 0 ? same : letter ? LETTERS.indexOf(letter[1].toUpperCase()) : -1;
      return { text: r[question] ?? '', options, right: right >= 0 ? right : null };
    }),
  );
}

const optionOf = (title: string) => LETTERS.indexOf((title.match(/^(?:option\s*)?\(?([A-E])\)?$/i)?.[1] ?? '').toUpperCase());

function review(all: Draft[]): Found {
  const problems: string[] = [];
  const questions = all.map((q, i) => {
    const options = Array.from(q.options, (o) => o ?? '');
    const say = (what: string) => problems.push(`Question ${i + 1} ${what}`);
    if (!q.text) say('has no question.');
    else if (options.length < 2) say('has fewer than 2 options.');
    else if (options.some((o) => !o)) say(`has nothing for option ${LETTERS[options.findIndex((o) => !o)]}.`);
    return { text: q.text, options, right: q.right !== null && q.right < options.length ? q.right : null };
  });
  return { questions, problems };
}

export const BLANK_SHEET = [
  ['Question', 'A', 'B', 'C', 'D', 'E', 'Answer'],
  ['What is the capital of Nigeria? (Replace this example.)', 'Lagos', 'Abuja', 'Kano', 'Ibadan', '', 'B'],
  ['Solve $x^2 = 16$ for the positive value of x. Maths goes between $ signs.', '2', '4', '8', '$\\sqrt{8}$', '', 'B'],
];
