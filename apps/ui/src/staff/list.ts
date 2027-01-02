/** One student a line: admission number, then name. Works for a paste from Excel (tabs) or a typed list (commas). */
export function readList(text: string): { admissionNo: string; name: string }[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const [, admissionNo, name] = line.match(/^([^\t,]+)[\t,]\s*(.+)$/) ?? [];
    if (!admissionNo || !name?.trim()) throw new Error(`Line ${i + 1} needs an admission number, a comma, then a name.`);
    return { admissionNo: admissionNo.trim(), name: name.replace(/[\t,]+\s*/g, ' ').trim() };
  });
}

export interface Columns { /** The row of titles, or -1. */ header: number; admissionNo: number; names: number[]; class: number }
export interface Incoming { admissionNo: string; name: string; className: string }

const ADMISSION = /\b(adm|admn|admission|reg|regn|registration|matric|student'?s? (no|id|number|code))\b/i;
const NOT_ADMISSION = /\bdate\b|\byear\b/i;
const NAME = /\bnames?\b|\bsurname\b/i;
const NOT_NAME = /\b(class|parent|guardian|father|mother|school|user|house|subject)/i;
const WHOLE_NAME = /^(full|student'?s?|pupil'?s?|candidate'?s?)?\s*names?( of (students?|pupils?|candidates?))?$/i;
const NOT_CLASS = /\b(teacher|master|mistress|position|size|captain)\b/i;
const CLASS = /\bclass\b|\bform\b|\barm\b/i;

/** Finds the columns by their titles, which may sit under the school's name. Without titles, admission number then name. */
export function guessColumns(rows: string[][]): Columns {
  for (const [header, row] of rows.slice(0, 15).entries()) {
    const admissionNo = row.findIndex((c) => ADMISSION.test(c) && !NOT_ADMISSION.test(c));
    const all = row.flatMap((c, i) => (i !== admissionNo && NAME.test(c) && !NOT_NAME.test(c) ? [i] : []));
    if (admissionNo < 0 || !all.length) continue;
    const whole = all.find((i) => WHOLE_NAME.test(row[i]));
    return { header, admissionNo, names: whole === undefined ? all.slice(0, 3) : [whole], class: row.findIndex((c, i) => i !== admissionNo && !all.includes(i) && CLASS.test(c) && !NOT_CLASS.test(c)) };
  }
  return { header: -1, admissionNo: 0, names: [1], class: -1 };
}

/** The students in the chosen columns, and what is wrong with any row that can't be used. */
export function pickStudents(rows: string[][], c: Columns, oneClass: string): { students: Incoming[]; problems: string[] } {
  const students: Incoming[] = [];
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for (const row of rows.slice(c.header + 1)) {
    const admissionNo = row[c.admissionNo] ?? '';
    const name = c.names.map((i) => row[i] ?? '').filter(Boolean).join(' ');
    const className = c.class < 0 ? oneClass : row[c.class] ?? '';
    if (!admissionNo && !name) continue;
    const before = seen.get(admissionNo.toLowerCase());
    if (!admissionNo) problems.push(`${name} has no admission number.`);
    else if (!name) problems.push(`${admissionNo} has no name.`);
    else if (!className) problems.push(`${name} has no class.`);
    else if (before) problems.push(`${before} and ${name} have the same admission number, ${admissionNo}.`);
    else {
      seen.set(admissionNo.toLowerCase(), name);
      students.push({ admissionNo, name, className });
    }
  }
  return { students, problems };
}
