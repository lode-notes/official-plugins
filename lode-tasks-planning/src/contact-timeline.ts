import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { frontmatter, noteTitle } from './markdown';
import { taskDate } from './recurrence';
import type { PlannedTask } from './tasks';

function linkTargets(value: unknown): string[] {
  const values = isSeq(value) ? value.items.map((item) => isScalar(item) ? item.value : null) : [value];
  return values.flatMap((item) => {
    if (typeof item !== 'string') return [];
    const target = /^\[\[([^#|\]]+)(?:#[^|\]]*)?(?:\|[^\]]*)?\]\]$/u.exec(item.trim())?.[1].trim();
    return target ? [target] : [];
  });
}

function properties(source: string) {
  const block = frontmatter(source);
  const doc = block && parseDocument(block.text, { logLevel: 'silent' });
  const get = (key: string): unknown => doc && !doc.errors.length && isMap(doc.contents) ? doc.get(key) : undefined;
  const date = (key: string) => {
    const value = get(key);
    return typeof value === 'string' && taskDate(value) ? value : undefined;
  };
  return {
    related: linkTargets(get('timeline_for')),
    people: linkTargets(get('people')),
    date: date('date'),
    due: date('due'),
    awaitingReply: get('awaiting_reply') === true,
  };
}

const pathKey = (path: string) => path.normalize('NFC').toLowerCase().replace(/\.md$/i, '');
const collator = new Intl.Collator(undefined, { numeric: true });

export class ContactTimelineIndex {
  private cache = new Map<string, { source: string; props: ReturnType<typeof properties> }>();

  read(notes: readonly { path: string }[], documents: readonly { path: string; source: string }[]) {
    const paths = new Map<string, string | null>();
    const names = new Map<string, string | null>();
    const add = (index: Map<string, string | null>, key: string, path: string) =>
      index.set(key, index.has(key) ? null : path);
    for (const { path } of notes) {
      add(paths, pathKey(path), path);
      add(names, pathKey(path.split('/').at(-1)!), path);
    }
    const resolve = (targets: string[]) => targets.flatMap((target) => {
      const key = pathKey(target.replace(/^\//u, ''));
      const path = paths.has(key) || target.includes('/') ? paths.get(key) : names.get(key);
      return path ? [path] : [];
    });

    const next = new Map<string, { source: string; props: ReturnType<typeof properties> }>();
    const records = new Map<string, ReturnType<typeof properties>>();
    const activity = new Map<string, string[]>();
    for (const { path, source } of documents) {
      const cached = this.cache.get(path);
      const entry = cached?.source === source ? cached : { source, props: properties(source) };
      next.set(path, entry);
      records.set(path, entry.props);
      for (const target of new Set(resolve(entry.props.related))) {
        if (target === path) continue;
        const linked = activity.get(target);
        if (linked) linked.push(path);
        else activity.set(target, [path]);
      }
    }
    this.cache = next;
    return { records, activity, resolve };
  }
}

export function contactTimeline(index: ReturnType<ContactTimelineIndex['read']>, record: string, tasks: readonly PlannedTask[]) {
  const paths = [record, ...(index.activity.get(record) ?? [])];
  const scope = new Set(paths);
  const people = new Set<string>();
  const entries = paths.flatMap((path) => {
    const props = index.records.get(path);
    if (!props) return [];
    for (const person of index.resolve(props.people)) if (person !== record) people.add(person);
    return [{ path, ...props }];
  });
  return {
    people: [...people].sort((a, b) => collator.compare(noteTitle(a), noteTitle(b)) || collator.compare(a, b)),
    tasks: tasks.filter((task) => scope.has(task.path) && !task.checked && !task.parts.fields.cancelled)
      .sort((a, b) => (a.due ?? '9999-99-99').localeCompare(b.due ?? '9999-99-99')),
    attention: entries.filter(({ due, awaitingReply }) => due || awaitingReply),
    dated: entries.filter(({ date }) => date)
      .sort((a, b) => b.date!.localeCompare(a.date!) || collator.compare(a.path, b.path)),
  };
}
