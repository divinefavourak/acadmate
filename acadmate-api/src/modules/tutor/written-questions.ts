export interface WrittenQuestion { text: string; options: string[]; answer: number; explanation: string }

/** The JSON array in a reply, which models sometimes wrap in a code block. */
function array(reply: string | null): unknown[] {
  const found = /\[[\s\S]*\]/.exec(reply ?? '');
  if (!found) return [];
  try {
    const value: unknown = JSON.parse(found[0]);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

const filled = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;

/** Only questions we can show: four different options and one answer. */
export function readQuestions(reply: string | null): WrittenQuestion[] {
  return array(reply).flatMap((raw) => {
    const q = (raw ?? {}) as Record<string, unknown>;
    const { text, options, answer, explanation } = q;
    if (!filled(text, 1500) || !filled(explanation, 1500) || !Array.isArray(options) || options.length !== 4) return [];
    if (!options.every((o) => filled(o, 400)) || new Set(options.map((o: string) => o.trim().toLowerCase())).size !== 4) return [];
    if (!Number.isInteger(answer) || (answer as number) < 0 || (answer as number) > 3) return [];
    return [{ text, options: options as string[], answer: answer as number, explanation }];
  });
}

export const askToSolve = (questions: WrittenQuestion[]): string =>
  questions.map((q, i) => `Question ${i + 1}\n${q.text}\n${q.options.map((o, n) => `${n}. ${o}`).join('\n')}`).join('\n\n');

/** Keeps the questions where a second try, without seeing the answer, agreed with the first. */
export function agreed(questions: WrittenQuestion[], reply: string | null): WrittenQuestion[] {
  const answers = array(reply);
  return answers.length === questions.length ? questions.filter((q, i) => q.answer === answers[i]) : [];
}
