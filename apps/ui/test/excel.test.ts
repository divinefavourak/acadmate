import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { readCsv, readSheet, writeSheet } from '../src/staff/excel.ts';
import { guessColumns, pickStudents } from '../src/staff/list.ts';

test('reads a real spreadsheet with a heading, zeros in front and long numbers', () => {
  const rows = readSheet(readFileSync(new URL('files/list.xlsx', import.meta.url)));
  const { students, problems } = pickStudents(rows, guessColumns(rows), '');
  assert.deepEqual(problems, []);
  assert.deepEqual(students, [
    { admissionNo: '00042', name: 'Obi & Sons Adá', className: 'SS3 A' },
    { admissionNo: '202400012345', name: 'Ade', className: 'SS3 B' },
  ]);
});

test('reads prefixed tags, split text and skipped cells, and passes over hidden sheets', () => {
  const sheet = (rows: string) => strToU8(`<x:worksheet><x:sheetData>${rows}</x:sheetData></x:worksheet>`);
  const file = zipSync({
    'xl/workbook.xml': strToU8('<x:workbook><x:sheets><x:sheet name="Old" sheetId="1" state="hidden" r:id="a"/><x:sheet name="New" sheetId="2" r:id="b"/></x:sheets></x:workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="a" Target="worksheets/one.xml"/><Relationship Id="b" Target="/xl/worksheets/two.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8('<x:sst><x:si/><x:si><x:r><x:t>Ada </x:t></x:r><x:r><x:t>O&#39;Bi</x:t></x:r><x:rPh><x:t>no</x:t></x:rPh></x:si></x:sst>'),
    'xl/worksheets/one.xml': sheet('<x:row><x:c t="str"><x:v>hidden</x:v></x:c></x:row>'),
    'xl/worksheets/two.xml': sheet('<x:row r="1"><x:c r="A1"><x:v>7</x:v></x:c><x:c r="B1"/><x:c r="C1" t="s"><x:v>1</x:v></x:c></x:row>'),
  });
  assert.deepEqual(readSheet(file), [['7', '', "Ada O'Bi"]]);
});

test('reads CSV with quotes, other separators and old Windows letters', () => {
  assert.deepEqual(readCsv('a,"b, ""c""\nd"\r\n1,2'), [['a', 'b, "c"\nd'], ['1', '2']]);
  assert.deepEqual(readSheet(strToU8('\ufeffReg No;Name\n1;Ada')), [['Reg No', 'Name'], ['1', 'Ada']]);
  assert.deepEqual(readCsv('No;Name\n1;"Obi, Ada, Chi, B."\n2;"Bello, Sani, K."')[1], ['1', 'Obi, Ada, Chi, B.'], 'commas inside quotes don’t count');
  assert.deepEqual(readCsv('GREENFIELD\nNo,Name')[1], ['No', 'Name']);
  assert.deepEqual(readSheet(Uint8Array.from([0x31, 0x2c, 0x41, 0x64, 0xe1])), [['1', 'Adá']]);
});

test('says what to do with an old Excel file or a broken one', () => {
  assert.throws(() => readSheet(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 1])), /Save As/);
  assert.throws(() => readSheet(Uint8Array.from([0x50, 0x4b, 3, 4, 9, 9])), /can’t be opened/);
});

test('finds the right columns', () => {
  const at = (...row: string[]) => guessColumns([row, []]);
  assert.deepEqual(at('S/N', 'Student Name', 'Class', 'Reg. No'), { header: 0, admissionNo: 3, names: [1], class: 2 });
  assert.deepEqual(at('Admission Date', 'Adm No', 'First Name', 'Last Name', "Parent's Name"), { header: 0, admissionNo: 1, names: [2, 3], class: -1 });
  assert.equal(at('Adm No', 'Name', 'Class Teacher', 'Class').class, 3);
  assert.deepEqual(at('Matric Number', 'Class Name', 'Full Name'), { header: 0, admissionNo: 0, names: [2], class: 1 });
  assert.deepEqual(at('SS3/001', 'Ada Obi'), { header: -1, admissionNo: 0, names: [1], class: -1 });
});

test('names the rows that need correcting', () => {
  const { students, problems } = pickStudents([['1', 'Ada'], ['1', 'Bola'], ['', 'Chi'], ['4', ''], ['', '']], { header: -1, admissionNo: 0, names: [1], class: -1 }, 'SS3');
  assert.equal(students.length, 1);
  assert.deepEqual(problems, ['Ada and Bola have the same admission number, 1.', 'Chi has no admission number.', '4 has no name.']);
});

test('what it writes, it can read', () => {
  const rows = [['Name', 'Score'], ['=1+1 <b> & "x"', 95.5], ['Adá', 0]];
  assert.deepEqual(readSheet(writeSheet('Mock: 1/2', rows)), rows.map((r) => r.map(String)));
});
