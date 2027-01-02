import { isNode, isSeq, parseDocument } from 'yaml';
import { frontmatter, tagKey, tagName } from './markdown';
import { targetIndex } from './objects';
import { recordBlocks } from './records';

type Data = Record<string, unknown>;
interface Entry {
  path: string; from: number; name?: string; tags: string[]; values: Data;
}
interface Rule { type?: string; choices?: string[]; required?: boolean; link?: string }
interface Schema { page: Entry; parents: string[]; rules: Map<string, Rule> }
type Problem = 'schema' | 'yaml' | 'conflict' | 'missing' | 'value' | 'wrong' | 'unknown' | 'ambiguous';
export const reportDefaults = { notes: true, records: true, requireAll: false, links: true };
const map = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): unknown[] => v == null ? [] : Array.isArray(v) ? v : [v];
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string' && x.trim());
const tag = (v: unknown) => typeof v === 'string' ? tagKey(tagName(v) ?? '') : '';
const tags = (v: Data) => [...list(v.tags), ...list(v.tag)].map(tag).filter(Boolean);

function schemaFor(page: Entry): Schema {
  const raw = page.values['lode-tag-schema'];
  if (!map(raw)) throw Error();
  const { fields = {}, required = [], links = {}, extends: parents = [] } = raw;
  if (!map(fields) || !map(links) || !strings(required) || !strings(parents) || !parents.every(tag)) throw Error();
  const rules = new Map<string, Rule>();
  for (const [key, value] of Object.entries(fields)) {
    if (strings(value) && value.length) rules.set(key, { type: 'text', choices: value });
    else if (typeof value === 'string' && ['text','date','number','checkbox','list'].includes(value)) rules.set(key, { type: value });
    else throw Error();
  }
  for (const key of required) rules.set(key, { ...rules.get(key), required: true });
  for (const [key, value] of Object.entries(links)) {
    if (!tag(value)) throw Error();
    rules.set(key, { ...rules.get(key), link: tag(value) });
  }
  return { page, parents: parents.map(tag), rules };
}

function valid(rule: Rule, value: unknown) {
  switch (rule.type) {
    case 'list': return strings(value);
    case 'number': return Number.isFinite(value);
    case 'checkbox': return typeof value === 'boolean';
    case 'text': return typeof value === 'string' && (!rule.choices || rule.choices.includes(value));
    case 'date': return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
    default: return true;
  }
}

export function schemaReport(docs: readonly {path: string; source: string}[],
  projectTags: readonly {key: string; paths: readonly string[]}[], options = reportDefaults) {
  const notes: Entry[] = [], rows: Entry[] = [];
  const schemas = new Map<string, Schema | null>();
  const issues: { entry: Entry; problem: Problem; field: string; expected: string }[] = [];
  function report(entry: Entry, problem: Problem, field = '', expected = '') {
    issues.push({ entry, problem, field, expected });
  }
  const byPath = new Map<string, string[]>();
  for (const {key, paths} of projectTags) for (const path of paths) {
    const names = byPath.get(path) ?? [];
    names.push(tagKey(key));
    byPath.set(path, names);
  }
  for (const {path, source} of docs) {
    const note: Entry = { path, from: 0, tags: byPath.get(path) ?? [], values: {} };
    notes.push(note);
    const header = frontmatter(source);
    if (header) {
      try {
        const doc = parseDocument(header.text, { logLevel: 'silent' });
        const values = doc.toJS({ maxAliasCount: 0 }) ?? {};
        if (doc.errors.length || !map(values)) throw Error();
        note.values = values;
        note.tags = [...new Set([...note.tags, ...tags(values)])];
      } catch { report(note, 'yaml'); }
      if (Object.hasOwn(note.values, 'lode-tag-schema')) {
        const aliases = [...list(note.values.aliases), ...list(note.values.alias)]
          .filter(x => typeof x === 'string' && x.trim().startsWith('#')).map(tag).filter(Boolean);
        if (!aliases.length) report(note, 'schema');
        for (const key of new Set(aliases)) {
          try {
            if (schemas.has(key)) throw Error();
            schemas.set(key, schemaFor(note));
          } catch { schemas.set(key, null); report(note, 'schema', '#' + key); }
        }
      }
    }
    for (const {text, offset} of recordBlocks(source)) {
      try {
        const doc = parseDocument(text, { logLevel: 'silent' });
        const values = doc.toJS({ maxAliasCount: 0 });
        if (doc.errors.length || !isSeq(doc.contents) || !values.length) throw Error();
        for (const [i, v] of values.entries()) {
          const item = doc.contents.items[i];
          const from = offset + (isNode(item) ? item.range?.[0] ?? 0 : 0);
          if (!map(v) || typeof v.type !== 'string' || !v.type.trim()) {
            if (options.records) report({ ...note, from }, 'yaml', 'type');
            continue;
          }
          rows.push({ path, from, name: String(v.name || v.title || v.id || '').trim(),
            values: v, tags: [...new Set([tag(v.type), ...tags(v)].filter(Boolean))] });
        }
      } catch { if (options.records) report({ ...note, from: offset }, 'yaml'); }
    }
  }
  const resolve = targetIndex(rows, notes);
  const inherited = new Map<string, Map<string, Rule>>();
  for (const [key, schema] of schemas) {
    if (!schema) continue;
    const rules = new Map<string, Rule>();
    const seen = new Set<string>(), active = new Set<string>();
    const stack = [{ key, leave: false }];
    while (stack.length) {
      const next = stack.pop()!;
      if (next.leave) { active.delete(next.key); continue; }
      const parent = schemas.get(next.key);
      if (!parent || active.has(next.key)) { report(schema.page, 'schema', '#' + next.key); continue; }
      if (seen.has(next.key)) continue;
      seen.add(next.key);
      active.add(next.key);
      for (const [field, rule] of parent.rules) {
        const prior = rules.get(field);
        if (!prior) rules.set(field, rule);
        else if (!prior.type && rule.type) rules.set(field, { ...rule, ...prior });
      }
      stack.push({ ...next, leave: true }, ...parent.parents.slice().reverse().map(key => ({ key, leave: false })));
    }
    inherited.set(key, rules);
  }
  let checked = 0;
  for (const entry of [...(options.notes ? notes : []), ...(options.records ? rows : [])]) {
    const rules = new Map<string, Rule | null>();
    for (const key of entry.tags) for (const [field, rule] of inherited.get(key) ?? []) {
      const prior = rules.get(field);
      if (prior === null) continue;
      if (prior && ((prior.type && rule.type && prior.type !== rule.type) ||
        (prior.type && rule.type && JSON.stringify(prior.choices) !== JSON.stringify(rule.choices)) ||
        (prior.link && rule.link && prior.link !== rule.link))) {
        report(entry, 'conflict', field);
        rules.set(field, null);
      } else rules.set(field, { ...prior, ...rule });
    }
    if (rules.size) checked++;
    for (const [field, rule] of rules) {
      if (!rule) continue;
      const value = Object.hasOwn(entry.values, field) ? entry.values[field] : undefined;
      const expected = rule.choices?.join(' / ') ?? rule.type ?? '';
      if (value == null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && !value.length)) {
        if (rule.required || options.requireAll) report(entry, 'missing', field, expected);
        else if (value != null && !valid(rule, value)) report(entry, 'value', field, expected);
        continue;
      }
      if (!valid(rule, value)) { report(entry, 'value', field, expected); continue; }
      if (options.links && rule.link) for (const raw of list(value)) {
        const name = typeof raw === 'string' && /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(raw.trim())?.[1].trim();
        const target = name ? resolve(entry.path, name) : undefined;
        if (!target?.tags.includes(rule.link)) report(entry,
          target === null ? 'ambiguous' : target ? 'wrong' : 'unknown', field, `${name || '…'} → #${rule.link}`);
      }
    }
  }
  return { issues, checked, schemas: inherited.size };
}
