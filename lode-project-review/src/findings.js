const word = /[\p{L}\p{N}\p{M}_]+/gu;
const noProse = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'HTMLTag',
  'CommentBlock', 'Comment', 'ObsidianBlockComment', 'ObsidianInlineComment', 'InlineMath', 'DisplayMath',
  'Link', 'Image', 'WikiLink', 'WikiImage', 'Autolink', 'URL', 'NoteTag', 'PluginBlockFence', 'PluginBlockLiteral']);
const taskDate = /(?<!\S)(?:📅[ \t]+(\d{4}-\d{2}-\d{2})(?=[.,;:!?)]?(?:\s|$))|\[due[ \t]*::[ \t]*(\d{4}-\d{2}-\d{2})[ \t]*\])/giu;

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
}

function validDate(day) {
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().startsWith(day + 'T');
}

export function indexTitles(notes) {
  const unique = new Map();
  for (const { path, title } of notes) {
    const key = title.toLowerCase();
    unique.set(key, unique.has(key) ? null : { path, title });
  }
  const index = new Map();
  for (const entry of unique.values()) {
    if (!entry) continue;
    const { title } = entry;
    const first = title.match(word)?.[0];
    if (!first || !title.startsWith(first) || !/[\p{L}\p{N}\p{M}_]$/u.test(title) || [...title].length < 3) continue;
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`${escaped}(?![\\p{L}\\p{N}\\p{M}_])`, 'iyu');
    const key = first.toLowerCase();
    if (!index.has(key)) index.set(key, []);
    index.get(key).push({ ...entry, pattern });
  }
  for (const entries of index.values()) entries.sort((a, b) => b.title.length - a.title.length);
  return index;
}

export function noteFindings(path, source, { links, titles, parse, today, broken = true, overdue = true, suggested = true, stats }) {
  const results = [];
  const occurrences = new Map();
  const destinations = new Set(suggested ? links.flatMap(({ destination }) => destination ? [destination.path] : []) : []);
  destinations.add(path);
  const add = (kind, label, from, to, identity, detail = '') => {
    const key = JSON.stringify([kind, path, identity]);
    const count = occurrences.get(key) ?? 0;
    occurrences.set(key, count + 1);
    const anchorOffset = Math.min(from, 24);
    const anchor = source.slice(from - anchorOffset, to + 24);
    results.push({ id: `${key}:${count}`, kind, path, label, detail, from, to, anchor, anchorOffset });
  };
  for (const { destination, target, label, from, to } of broken ? links : []) {
    const file = target.split('#', 1)[0].trim();
    if (!destination && file && !file.startsWith('//') && !/^[a-z][a-z\d+.-]*:|::/iu.test(file)) {
      add('broken', label && label !== target ? `${label} → ${target}` : target, from, to, target);
    }
  }

  if (!stats && !overdue && !suggested) return results;
  const { tree, bodyStart } = parse(source);
  tree.iterate({ enter(node) {
    if (noProse.has(node.name)) return false;
    const from = bodyStart + node.from;
    if (stats && node.name === 'Task' && source.startsWith('[ ]', from)) stats.open++;
    if (overdue && node.name === 'Task' && source.startsWith('[ ]', from)) {
      const lineEnd = source.indexOf('\n', from);
      const end = lineEnd < 0 ? source.length : lineEnd;
      const line = source.slice(from + 3, end);
      const ignored = [];
      node.node.cursor().iterate((child) => {
        if (bodyStart + child.from >= end) return false;
        if (noProse.has(child.name)) {
          const start = bodyStart + child.from;
          const stop = bodyStart + child.to;
          // A bare inline due field can parse as a shortcut reference.
          if (child.name !== 'Link' || !/^\[due[ \t]*::[^\]\n]*\]$/iu.test(source.slice(start, stop))) {
            ignored.push([start, stop]);
          }
          return false;
        }
      });
      let due;
      for (const match of line.matchAll(taskDate)) {
        const position = from + 3 + match.index;
        const day = match[1] ?? match[2];
        if (validDate(day) && !ignored.some(([start, stop]) => position >= start && position < stop)) due = day;
      }
      if (due && due < today) add('overdue', line.trim(), from, end, line.trim(), due);
    }
    const task = node.name === 'Task';
    if (!suggested || (!task && node.name !== 'Paragraph')) return;
    const text = source.slice(from, bodyStart + node.to);
    const ignored = [];
    node.node.cursor().iterate((child) => {
      if (child.name === 'TaskMarker' || noProse.has(child.name)) {
        ignored.push({ from: child.from - node.from, to: child.to - node.from });
        return false;
      }
    });
    if (task) {
      // Keep calendar metadata out of prose even when the date is malformed.
      for (const match of text.matchAll(/(?<!\S)📅[ \t]+\d{4}-\d{2}-\d{2}\S*/gu)) {
        ignored.push({ from: match.index, to: match.index + match[0].length });
      }
      ignored.sort((a, b) => a.from - b.from);
    }
    let end = 0;
    let excluded = 0;
    for (const match of text.matchAll(word)) {
      const offset = match.index;
      if (offset < end) continue;
      while (ignored[excluded]?.to <= offset) excluded++;
      if (ignored[excluded]?.from <= offset) continue;
      for (const { path: target, title, pattern } of titles.get(match[0].toLowerCase()) ?? []) {
        pattern.lastIndex = offset;
        const name = pattern.exec(text)?.[0];
        if (!name || (ignored[excluded] && ignored[excluded].from < offset + name.length)) continue;
        end = offset + name.length;
        if (!destinations.has(target)) {
          add('suggested', title, from + offset, from + end, target, target);
          destinations.add(target);
        }
        break;
      }
    }
    return false;
  } });
  return results;
}

export async function scanIndex(index, notes, parse, signal, { broken = true, overdue = true, suggested = true, stats } = {}) {
  if (!stats && !broken && !overdue && !suggested) return [];
  const titles = suggested ? indexTitles(index.notes) : undefined;
  const today = localDay();
  const findings = [];
  let yieldAt = performance.now() + 16;
  for (const { path, source: raw } of index.documents) {
    signal.throwIfAborted();
    const source = raw.replace(/^\ufeff/u, '').replace(/\r\n?/g, '\n');
    const links = broken || suggested ? await notes.links(path, source) : [];
    signal.throwIfAborted();
    for (const finding of noteFindings(path, source, { links, titles, parse, today, broken, overdue, suggested, stats })) findings.push(finding);
    if (performance.now() >= yieldAt) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      yieldAt = performance.now() + 16;
    }
  }
  signal.throwIfAborted();
  return findings.sort((a, b) => a.kind.localeCompare(b.kind) || a.detail.localeCompare(b.detail)
    || a.path.localeCompare(b.path) || a.from - b.from);
}
