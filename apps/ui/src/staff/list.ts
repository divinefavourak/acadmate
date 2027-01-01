/** One student a line: admission number, then name. Works for a paste from Excel (tabs) or a typed list (commas). */
export function readList(text: string): { admissionNo: string; name: string }[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const [, admissionNo, name] = line.match(/^([^\t,]+)[\t,]\s*(.+)$/) ?? [];
    if (!admissionNo || !name?.trim()) throw new Error(`Line ${i + 1} needs an admission number, a comma, then a name.`);
    return { admissionNo: admissionNo.trim(), name: name.replace(/[\t,]+\s*/g, ' ').trim() };
  });
}
