/**
 * Comprehension questions carry their passage inside the question text:
 *
 *   Read the passage and answer the question that follows.
 *
 *   "For years the people of Oke-Ado fetched water ..."
 *
 *   According to the passage, one effect of the borehole was that
 *
 * splitPassage pulls the three parts apart so the CBT can show the passage in
 * its own reader. It is deliberately strict: the first paragraph must be an
 * instruction that mentions a passage or extract, there must be at least
 * three paragraphs, and the passage must be long enough to be one. Anything
 * else returns null and the question shows as written.
 */

const INSTRUCTION = /\b(passages?|extracts?|excerpts?|read the following|comprehension)\b/i;
const MIN_PASSAGE_LENGTH = 120;

export type SplitPassage = {
  /** "Read the passage and answer the question that follows." */
  intro: string;
  /** The passage itself, one or more paragraphs, without wrapping quotes. */
  passage: string;
  /** The question asked about it. */
  stem: string;
};

export function splitPassage(text: string): SplitPassage | null {
  const parts = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 3 || !INSTRUCTION.test(parts[0])) return null;
  const passage = unquote(parts.slice(1, -1).join("\n\n"));
  if (passage.length < MIN_PASSAGE_LENGTH) return null;
  return { intro: parts[0], passage, stem: parts[parts.length - 1] };
}

/** Drops one pair of quotes around the whole passage, straight or curly. */
function unquote(s: string): string {
  const m = s.match(/^["“]([\s\S]*)["”]$/);
  return m ? m[1].trim() : s;
}

/**
 * 1-based number of the nearest earlier question that shows the same passage,
 * or null. Lets the reader say "same as question 3" on a run of questions.
 */
export function previousWithPassage(texts: string[], index: number, passage: string): number | null {
  for (let i = index - 1; i >= 0; i--) {
    if (splitPassage(texts[i])?.passage === passage) return i + 1;
  }
  return null;
}
