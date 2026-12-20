import { GFM, parser } from '@lezer/markdown';
import { isMap, parseDocument } from 'yaml';

const fileName = (path: string) => path.split('/').at(-1) ?? path;
export const noteTitle = (path: string) => fileName(path).replace(/\.md$/i, '');
export const isMarkdown = (path: string) => /\.md$/i.test(path);
export const doingTaskComment = '<!-- lode-task:doing -->';
export const markdownParser = parser.configure(GFM);
export type JournalKind = 'daily' | 'weekly';

export function templateDate(date: Date) {
  return [String(date.getFullYear()).padStart(4, '0'), date.getMonth() + 1, date.getDate()]
    .map((value) => String(value).padStart(2, '0')).join('-');
}

export function calendarDate(year: number, month: number, day: number) {
  const date = new Date(0);
  date.setFullYear(year, month, day);
  date.setHours(12, 0, 0, 0);
  return date;
}

export function shiftDay(date: Date, days: number) {
  return calendarDate(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function monthWeeks(month: Date, firstDay = 1) {
  const first = calendarDate(month.getFullYear(), month.getMonth(), 1);
  const start = shiftDay(first, -((first.getDay() + 7 - firstDay) % 7));
  const last = calendarDate(first.getFullYear(), first.getMonth() + 1, 0);
  const rows: Date[][] = [];
  for (let monday = start; monday <= last; monday = shiftDay(monday, 7)) {
    rows.push(Array.from({ length: 7 }, (_, day) => shiftDay(monday, day)));
  }
  return rows;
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

const tagPath = /[\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*/u.source;
const fullTag = new RegExp(`^${tagPath}$`, 'u');
const inlineTag = new RegExp(`^#(${tagPath})(?![\\p{L}\\p{M}\\p{N}_/-])`, 'u');

export function tagName(input: string) {
  const name = input.trim().replace(/^#/, '').normalize('NFC');
  if (fullTag.test(name) && /\p{L}/u.test(name)) return name;
}

export function tagKey(name: string) {
  return name.normalize('NFC').toLowerCase();
}

export function inlineTagAt(source: string, previous: string | undefined) {
  if (previous && !/[\s([{\u2018\u201c'",;!?*~>]/u.test(previous)) return;
  const match = inlineTag.exec(source);
  if (match && /\p{L}/u.test(match[1])) return { raw: match[0], name: match[1].normalize('NFC') };
}
