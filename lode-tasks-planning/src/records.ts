import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { frontmatter, markdownParser } from './markdown';

export type Values = Record<string, string | number | boolean>;
export interface RecordRow {
  from: number;
  to: number;
  values: Values;
  ranges: Map<string, [number, number]>;
}
export const example = 'type: decision\ntitle: ""\nstatus: open\nowner: ""';

function decode(text: string, offset: number, template = false) {
  const doc = parseDocument(text, { logLevel: 'silent' });
  if (doc.errors.length || doc.warnings.length) throw Error();
  const items = template ? [doc.contents] : isSeq(doc.contents) ? doc.contents.items : [];
  if (!items.length) throw Error();
  return items.map(item => {
    if (!isMap(item) || item.anchor || item.tag) throw Error();
    const ranges = new Map<string, [number, number]>();
    const values: Values = Object.create(null);
    for (const { key, value } of item.items) {
      if (!isScalar(key) || typeof key.value !== 'string' || !key.value.trim() || key.anchor || key.tag ||
          !isScalar(value) || !value.range || value.anchor || value.tag ||
          !['PLAIN','QUOTE_SINGLE','QUOTE_DOUBLE'].includes(value.type ?? '') ||
          !(typeof value.value === 'string' || typeof value.value === 'boolean' || Number.isFinite(value.value))) throw Error();
      values[key.value] = value.value as Values[string];
      ranges.set(key.value, [offset + value.range[0], offset + value.range[1]]);
    }
    if (typeof values.type !== 'string' || !values.type.trim()) throw Error();
    return { values, ranges, from: offset + item.range![0], to: offset + item.range![1] };
  });
}

export function templateValues(text: string) {
  try { return decode(text, 0, true)[0].values; } catch { return undefined; }
}

export function* recordBlocks(source: string) {
  if (!source.includes('records')) return;
  const start = frontmatter(source)?.end ?? 0;
  const body = source.slice(start);
  for (let node = markdownParser.parse(body).topNode.firstChild; node; node = node.nextSibling) {
    if (node.name !== 'FencedCode') continue;
    const info = node.getChild('CodeInfo');
    if (!info || body.slice(info.from, info.to).trim() !== 'records') continue;
    const marks = node.getChildren('CodeMark');
    const from = body.indexOf('\n', info.to) + 1;
    const to = body.lastIndexOf('\n', (marks[1]?.from ?? node.to) - 1) + 1;
    yield { text: marks.length === 2 ? body.slice(from, to) : '', offset: start + from, end: start + to };
  }
}

export function records(source: string) {
  const rows: RecordRow[] = [];
  let invalid = 0, append = -1;
  for (const { text, offset, end } of recordBlocks(source)) {
    try {
      if (!/^- /u.test(text)) throw Error();
      const parsed = decode(text, offset);
      rows.push(...parsed);
      if (append < 0 && !/^\.\.\.\s*$/mu.test(text)) append = end;
    } catch { invalid++; }
  }
  return { rows, invalid, append };
}

export function writeRecord(source: string, row: RecordRow | undefined, values: Values) {
  if (row) {
    const edits = [...row.ranges].filter(([key]) => row.values[key] !== values[key]);
    for (const [key, [from, to]] of edits.sort((a,b) => b[1][0] - a[1][0])) {
      source = source.slice(0, from) + JSON.stringify(values[key]) + source.slice(to);
    }
    return source;
  }
  const nl = source.includes('\r\n') ? '\r\n' : '\n';
  const item = '- ' + Object.entries(values).map(([k,v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(nl + '  ') + nl;
  const { append } = records(source);
  return append >= 0 ? source.slice(0, append) + item + source.slice(append)
    : source + (source ? nl + nl : '') + '```records' + nl + item + '```' + nl;
}
