import { frontmatter, inlineTagAt, markdownParser, noteTitle, tagKey } from './markdown';
import { records, type Values } from './records';

interface Link { label: string; target: string }
export interface NoteObject {
  path: string; from: number; to: number; anchor: string;
  kind: 'bullet' | 'paragraph' | 'table' | 'record';
  name: string; text: string; tags: string[]; fields: Values; links: Link[];
}

function links(text: string, field?: string) {
  const result: Link[] = [];
  for (const m of text.matchAll(/(?:([\p{L}_][\p{L}\p{N}_-]*)::\s*)?\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]/gu)) {
    result.push({ label: m[1] ?? field ?? 'link', target: m[2].trim() });
  }
  return result;
}

export function scanObjects(path: string, source: string, inspect = false) {
  const items: NoteObject[] = [];
  if (!inspect && !source.includes('#') && !source.includes('records')) return items;
  const start = frontmatter(source)?.end ?? 0;
  const body = source.slice(start);
  function add(kind: NoteObject['kind'], from: number, to: number, text: string, fields: Values, refs: Link[]) {
    const tags = new Set<string>();
    for (const m of text.matchAll(/#/g)) {
      const tag = inlineTagAt(text.slice(m.index), text[m.index - 1]);
      if (tag) tags.add(tagKey(tag.name));
    }
    if (!inspect && !tags.size && kind !== 'record') return;
    const name = String(fields.name || fields.title || fields.id || text.match(/\^([\w-]+)\s*$/u)?.[1] || '').trim();
    if (!inspect && !name && kind === 'record') return;
    items.push({ path, kind, from, to, anchor: source.slice(from, to), text, name, fields, tags: [...tags], links: refs });
  }
  markdownParser.parse(body).iterate({ enter(node) {
    if (!['Paragraph', 'Task', 'Table'].includes(node.name)) return;
    let text = body.slice(node.from, node.to);
    if (!inspect && !text.includes('#')) return false;
    const masks: [number, number][] = [];
    node.node.cursor().iterate(child => {
      if (['InlineCode', 'URL', 'HTMLTag', 'Comment', 'Escape'].includes(child.name)) {
        masks.push([child.from - node.from, child.to - node.from]);
        return false;
      }
    });
    for (const [a,b] of masks.reverse()) text = text.slice(0,a) + ' ' + text.slice(b);
    const kind = node.name === 'Table' ? 'table' : node.node.parent?.name === 'ListItem' ? 'bullet' : 'paragraph';
    const fields: Values = Object.create(null);
    for (const m of text.matchAll(/\[([\w-]+)::\s*([^\[\]\n]+)\]/gu)) fields[m[1]] = m[2].trim();
    add(kind, start + node.from, start + node.to, text, fields, links(text));
    return false;
  } });
  for (const { values, from, to } of records(source).rows) {
    const entries = Object.entries(values);
    add('record', from, to, entries.map(([k,v]) => `${k}: ${v}`).join(' · '), values,
      entries.flatMap(([k,v]) => links(String(v), k)));
  }
  return items.sort((a,b) => a.from - b.from);
}

export class ObjectIndex {
  private cache = new Map<string, { source: string; items: NoteObject[] }>();
  read(docs: readonly { path: string; source: string }[]) {
    const next = new Map<string, { source: string; items: NoteObject[] }>();
    const items = docs.flatMap(({ path, source }) => {
      const old = this.cache.get(path);
      const entry = old?.source === source ? old : { source, items: scanObjects(path, source) };
      next.set(path, entry);
      return entry.items;
    });
    this.cache = next;
    return items;
  }
}

export function queryObjects(items: NoteObject[], query: string) {
  const terms = tagKey(query).match(/(?:[^\s"]+|"[^"]*")+/gu)?.map(s => s.replaceAll('"','')) ?? [];
  return items.filter(item => terms.every(term => {
    if (term.startsWith('#')) return item.tags.includes(term.slice(1));
    const colon = term.indexOf(':');
    if (colon < 1) return tagKey(item.text).includes(term);
    const value = term.slice(colon + 1);
    const key = term.slice(0, colon);
    switch (key) {
      case 'kind': return item.kind === value;
      case 'path': return tagKey(item.path).includes(value);
      case 'name': return tagKey(item.name) === value;
      case 'rel': return item.links.some(l => tagKey(l.label) === value);
      case 'to': return item.links.some(l => tagKey(l.target) === value);
      default: return Object.entries(item.fields).some(([k,v]) => tagKey(k) === key && tagKey(String(v)) === value);
    }
  }));
}

// An ambiguous title must never silently jump to the first matching file or object.
export function targetIndex<T extends { path: string; name?: string }>(items: T[], notes: readonly T[]) {
  const names = new Map<string, T | null>();
  function register(name: string, target: T) {
    const key = tagKey(name);
    names.set(key, names.has(key) && names.get(key) !== target ? null : target);
  }
  for (const note of notes) {
    register(note.path, note);
    register(note.path.replace(/\.md$/i,''), note);
    register(noteTitle(note.path), note);
  }
  for (const item of items) if (item.name) {
    register(item.name, item);
    for (const path of [item.path, item.path.replace(/\.md$/i,''), noteTitle(item.path)]) {
      register(`${path}#^${item.name}`, item);
    }
  }
  return (path: string, target: string) => names.get(tagKey(target.startsWith('#^') ? path + target : target));
}

export function objectGraph(items: NoteObject[], notes: readonly { path: string }[]) {
  const resolve = targetIndex<NoteObject | { path: string }>(items, notes);
  const edges = items.flatMap(from => from.links.map(({label,target}) => ({
    from, label, target, to: resolve(from.path, target),
  })));
  return edges;
}
