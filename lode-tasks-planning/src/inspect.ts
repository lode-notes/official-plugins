import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { frontmatter, inlineTagAt, markdownParser, tagKey, tagName } from './markdown';
import { scanObjects, type NoteObject } from './objects';
import { scanTasks, type PlannedTask } from './tasks';
import { records } from './records';

export type Item = NoteObject | PlannedTask;
export type Capture = { path: string; markdown: string; ranges: readonly { head: number }[]; mainIndex: number };
export function objectPreferences(project: string) {
  const defaults = { query: '', limit: 25, graph: true, incoming: true, plain: true, paths: true,
    context: true, source: true, excluded: true };
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(`lode:objects:1:${project}`) ?? '{}') } as typeof defaults; }
  catch { return defaults; }
}
export const kind = (item: Item) => 'kind' in item ? item.kind : 'task';
export const raw = (item: Item) => 'anchor' in item ? item.anchor : item.line;
export const included = (item: Item) => !('kind' in item) || (item.kind === 'record' ? !!item.name : !!item.tags.length);

export function inspectNote(path: string, source: string) {
  return [...scanTasks(path, source), ...scanObjects(path, source, true)].sort((a,b) => a.from - b.from);
}

export function atCursor(items: Item[], source: string, head: number) {
  return items.filter(item => {
    const start = kind(item) === 'bullet' || kind(item) === 'record'
      ? source.lastIndexOf('\n', item.from - 1) + 1 : item.from;
    return start <= head && head <= item.to;
  });
}

export function inspectDetails(item: Item, source: string) {
  const header = frontmatter(source);
  const note = new Set<string>(), parents = new Set<string>(), hierarchy = new Set<string>();
  if (header) {
    const doc = parseDocument(header.text, { logLevel: 'silent' });
    for (const key of ['tag','tags']) {
      const value = isMap(doc.contents) && doc.contents.get(key, true);
      for (const v of isSeq(value) ? value.items : [value]) {
        const name = isScalar(v) && typeof v.value === 'string' && tagName(v.value);
        if (name) note.add(tagKey(name));
      }
    }
  }
  const start = header?.end ?? 0;
  const body = source.slice(start);
  const headings: string[] = [];
  function collect(text: string) {
    for (const m of text.matchAll(/#/g)) {
      const tag = inlineTagAt(text.slice(m.index), text[m.index - 1]);
      if (tag) parents.add(tagKey(tag.name));
    }
  }
  markdownParser.parse(body).iterate({ enter(node) {
    if (node.from + start > item.from) return false;
    const level = /^(?:ATX|Setext)Heading(\d)$/.exec(node.name);
    if (level && node.node.parent?.name === 'Document') {
      headings.length = Number(level[1]);
      headings[headings.length - 1] = body.slice(node.from, node.to);
    }
    if (node.name === 'ListItem' && node.to + start >= item.from) {
      const first = node.node.getChild('Paragraph') ?? node.node.getChild('Task');
      if (first && first.to + start < item.from) collect(body.slice(first.from, first.to));
    }
  } });
  headings.forEach(collect);
  for (const tag of item.tags) {
    for (let i = tag.indexOf('/'); i >= 0; i = tag.indexOf('/', i + 1)) hierarchy.add(tag.slice(0,i));
  }
  const fields = 'fields' in item ? item.fields : { ...item.parts.fields, title: item.title,
    checked: item.checked, priority: item.priority, status: item.status };
  const ranges: { key: string; from: number; to: number }[] = 'parts' in item ? item.parts.tokens.map(token => ({
    key: token.key, from: item.content + token.from, to: item.content + token.to,
  })) : [];
  if (kind(item) === 'record') {
    const row = records(source).rows.find(row => row.from === item.from);
    for (const [key, [from,to]] of row?.ranges ?? []) ranges.push({ key, from, to });
  }
  const position = (offset: number) => {
    const before = source.slice(0,offset);
    return `${before.split('\n').length}:${offset - before.lastIndexOf('\n')}`;
  };
  return { fields, ranges, note: [...note], parents: [...parents], hierarchy: [...hierarchy],
    position: `${position(item.from)} – ${position(item.to)}` };
}
