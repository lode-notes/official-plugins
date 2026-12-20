import { isMap, parseDocument } from 'yaml';

export const chartLanguage = 'lode-chart';
export const chartTableMarker = /^<!-- lode-chart-table: ([a-f0-9-]{36}) -->$/;
export const tableFormulaComment = /^(<!--\s*TBLFM:\s*)(.*?)\s*-->$/;

export function numericTableValue(value: string) {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN;
}

export function frontmatter(source: string) {
  const open = /^\uFEFF?---[ \t]*\r?\n/.exec(source);
  if (!open) return;
  const start = open[0].length;
  const close = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(source.slice(start));
  if (!close) return;
  const text = source.slice(start, start + close.index);
  // A slide deck can also start with a horizontal rule.
  if (text.trim() && !/^[ \t]*\{/m.test(text) && !/^[ \t]*(?:"(?:\\.|[^"\\\r\n])+"|'(?:''|[^'\r\n])+'|[\p{L}\p{N}_-][^:\r\n]*):(?:[ \t]|\r?$)/mu.test(text)) {
    const doc = parseDocument(text, { logLevel: 'silent' });
    if (doc.errors.length || !isMap(doc.contents)) return;
  }
  return { text, start, end: start + close.index + close[0].length };
}

// Spreadsheet exports can quote cells that contain delimiters, line breaks or doubled quotes.
export function delimitedRows(text: string, delimiter: string) {
  const rows: string[][] = [];
  const quotedCell = /"(?:[^"]|"")*"/y;
  let row: string[] = [];
  let start = 0;
  for (let index = 0; start < text.length || row.length; index = start) {
    let value: string;
    if (text[index] === '"') {
      quotedCell.lastIndex = index;
      const match = quotedCell.exec(text);
      if (!match) return;
      index = quotedCell.lastIndex;
      value = match[0].slice(1, -1).replaceAll('""', '"');
    } else {
      while (index < text.length && text[index] !== delimiter && text[index] !== '\n') index++;
      value = text.slice(start, index);
    }
    row.push(value);
    if (text[index] === delimiter) {
      start = index + 1;
      continue;
    }
    if (index < text.length && text[index] !== '\n') return;
    rows.push(row);
    row = [];
    start = index + 1;
  }
  return rows;
}

function validName(name: string) {
  return name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^\./.test(name) && !isReservedFileName(name);
}

function isReservedFileName(name: string) {
  return /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/i.test(name);
}

export type ChartFileFormat = 'csv' | 'tsv';

export function chartFileFormat(path: string): ChartFileFormat | undefined {
  const format = /\.([^.]+)$/.exec(path)?.[1].toLowerCase();
  if (format !== 'csv' && format !== 'tsv') return;
  const parts = path.split('/');
  if (/^lode trash$/i.test(parts[0]) || !parts.every(validName)) return;
  return format;
}
