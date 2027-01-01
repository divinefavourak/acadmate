/**
 * Tables inside question text, one line per row with " | " between cells:
 *
 *   Item | ₦
 *   Rent | 650
 *
 * It takes two or more lines in a row with the same number of cells, so a
 * stray bar in a sentence stays as written. Bars inside $maths$ don't count.
 */
export type TextPart = { text: string } | { rows: string[][] };

const MATH = /\$\$[\s\S]+?\$\$|\$(?!\$)[\s\S]+?\$/g;

export function splitTables(text: string): TextPart[] {
  if (!text.includes(" | ")) return [{ text }];
  const math: string[] = [];
  const masked = text.replace(MATH, (m) => `\u0001${math.push(m) - 1}\u0002`);
  const restore = (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_, i) => math[Number(i)]);

  const parts: TextPart[] = [];
  let plain: string[] = [];
  const flush = () => {
    // The table brings its own spacing, so blank lines around it go.
    const joined = restore(plain.join("\n")).replace(/^\n+|\n+$/g, "");
    if (joined.trim()) parts.push({ text: joined });
    plain = [];
  };
  const lines = masked.split("\n");
  for (let i = 0; i < lines.length; ) {
    const cells = lines[i].split(" | ");
    let end = i + 1;
    while (cells.length > 1 && end < lines.length && lines[end].split(" | ").length === cells.length) end++;
    if (end - i < 2) {
      plain.push(lines[i++]);
      continue;
    }
    flush();
    parts.push({ rows: lines.slice(i, end).map((line) => line.split(" | ").map((c) => restore(c.trim()))) });
    i = end;
  }
  flush();
  return parts;
}
