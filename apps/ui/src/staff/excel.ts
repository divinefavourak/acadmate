/** Reads the first sheet of an Excel or CSV file as rows of text, and writes simple Excel files. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const BIGGEST_PART = 60 * 1024 * 1024;
const MOST_COLUMNS = 200;
const XLS = [0xd0, 0xcf, 0x11, 0xe0];

export function readSheet(data: Uint8Array): string[][] {
  if (XLS.every((b, i) => data[i] === b)) throw new Error('This is an old or password-protected Excel file. In Excel, choose Save As, pick “Excel Workbook (.xlsx)” with no password, then use that file.');
  const rows = data[0] === 0x50 && data[1] === 0x4b ? readXlsx(data) : readCsv(decode(data));
  return rows.map((r) => r.map((c) => (c ?? '').replace(/\s+/g, ' ').trim())).filter((r) => r.some(Boolean));
}

/** Excel saves CSV in the old Windows letters unless told otherwise. */
function decode(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

export function readCsv(text: string): string[][] {
  // Not only the first line, which may be just the school's name.
  // Nor inside quotes: "Obi, Ada, Chi" says nothing about a file that uses semicolons.
  const top = text.slice(0, 50_000).replace(/"[^"]*"/g, '').split(/[\r\n]+/, 20).join('\n');
  const between = ['\t', ';', ','].map((c) => [c, top.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === between || c === '\n' || c === '\r') {
      rows[rows.length - 1].push(cell);
      cell = '';
      if (c === '\r' && text[i + 1] === '\n') i++;
      if (c !== between) rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

function readXlsx(data: Uint8Array): string[][] {
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(data, {
      filter: (f) => {
        if (!/^xl\/(workbook|sharedStrings|styles|worksheets\/[^/]+)\.xml$|^xl\/_rels\/workbook\.xml\.rels$/i.test(f.name)) return false;
        if (f.originalSize > BIGGEST_PART) throw new Error('too big');
        return true;
      },
    });
  } catch {
    throw new Error('This file can’t be opened. Save it again in Excel as “Excel Workbook (.xlsx)”.');
  }
  // Some programs put a prefix on every tag, as in <x:row>.
  const part = (name: string) => {
    const found = Object.keys(parts).find((n) => n.toLowerCase() === name.toLowerCase());
    return found ? strFromU8(parts[found]).replace(/<(\/?)[A-Za-z]\w*:/g, '<$1') : '';
  };
  const strings = [...part('xl/sharedStrings.xml').matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textIn(m[1] ?? ''));
  const pads = zeroPads(part('xl/styles.xml'));
  const links = new Map([...part('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)>/g)].map((m) => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const sheets = [...part('xl/workbook.xml').matchAll(/<sheet\b([^>]*)>/g)].filter((m) => !/hidden/i.test(attr(m[1], 'state')));
  for (const [, tag] of sheets) {
    const target = links.get(tag.match(/\b\w+:id="([^"]*)"/)?.[1] ?? '') ?? '';
    const rows = readRows(part(target.startsWith('/') ? target.slice(1) : `xl/${target}`), strings, pads);
    if (rows.some((r) => r.some(Boolean))) return rows;
  }
  return [];
}

function readRows(xml: string, strings: string[], pads: number[]): string[][] {
  const rows: string[][] = [];
  for (const [, inside] of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: string[] = [];
    for (const [, tag, body] of (inside ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = attr(tag, 'r') ? column(attr(tag, 'r')) : row.length;
      if (at >= MOST_COLUMNS) continue;
      while (row.length < at) row.push('');
      row[at] = cell(attr(tag, 't'), Number(attr(tag, 's') || 0), body ?? '', strings, pads);
    }
    rows.push(row);
  }
  return rows;
}

function cell(type: string, style: number, body: string, strings: string[], pads: number[]): string {
  if (type === 'inlineStr') return textIn(body);
  const value = plain(body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? '');
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'e') return '';
  if (type === 'str' || type === 'b' || type === 'd' || !value) return value;
  // A long number may be stored as 2.024E11, and 0012 as 12 shown with zeros in front.
  const number = Number(value);
  return Number.isFinite(number) ? String(number).padStart(pads[style] ?? 0, '0') : value;
}

/** For each cell style, how many digits it always shows. */
function zeroPads(xml: string): number[] {
  const codes = new Map([...xml.matchAll(/<numFmt\b([^>]*)>/g)].map((m) => [attr(m[1], 'numFmtId'), plain(attr(m[1], 'formatCode'))]));
  const cells = xml.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/)?.[0] ?? '';
  return [...cells.matchAll(/<xf\b([^>]*)>/g)].map((m) => {
    const code = codes.get(attr(m[1], 'numFmtId')) ?? '';
    return /^0+$/.test(code) ? code.length : 0;
  });
}

const column = (ref: string) => [...ref.replace(/[^A-Za-z]/g, '').toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const attr = (tag: string, name: string) => tag.match(new RegExp(`(?:^|\\s)${name}=(?:"([^"]*)"|'([^']*)')`))?.slice(1).find((v) => v !== undefined) ?? '';
/** `rPh` holds reading hints for Japanese, which aren't part of the text. */
const textIn = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => plain(m[1] ?? '')).join('');
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function plain(xml: string): string {
  return xml.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

// ─── Writing ─────────────────────────────────────────────────────────────────

const escape = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const letters = (n: number): string => (n >= 26 ? letters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';

/** One sheet, first row in bold and kept in view. Text stays text, so no name can act as a formula. */
export function writeSheet(name: string, rows: (string | number | null)[][]): Uint8Array {
  const widths = rows[0].map((_, i) => Math.min(50, Math.max(9, ...rows.map((r) => String(r[i] ?? '').length + 2))));
  const body = rows.map((row, y) => `<row r="${y + 1}">${row.map((v, x) => {
    if (v === null || v === '') return '';
    const at = `r="${letters(x)}${y + 1}"${y ? '' : ' s="1"'}`;
    return typeof v === 'number' ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${escape(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const sheet = escape(name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31).replace(/^'+|'+$/g, '') || 'Sheet1');
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${sheet}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf fontId="1" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([n, x]) => [n, strToU8(HEAD + x)])));
}

/** Gives the person a file to keep. */
export function saveSheet(name: string, rows: (string | number | null)[][]): void {
  const url = URL.createObjectURL(new Blob([writeSheet(name, rows) as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name.replace(/[\\/:*?"<>|]+/g, '-')}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
