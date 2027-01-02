import { t } from './translate.js';
import { prose } from './markdown.js';

const word = String.raw`[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[-_'’][\p{L}\p{N}\p{M}]+)*`;
const tokenEnd = new RegExp(String.raw`(?:^|[^\p{L}\p{N}\p{M}_'’;@#^/-])(;?${word}[’'_-]?|;)$`, 'u');
const wordSuffix = /^[\p{L}\p{M}\p{N}]*(?:[-_'’][\p{L}\p{M}\p{N}]+)*/u;
const words = new RegExp(word, 'gu');
const termPattern = new RegExp(String.raw`^${word}(?:[ \t]+${word})*$`, 'u');
const snippetPattern = /^;[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]{0,62}$/u;
const maxResults = 12;
const key = (text) => text.normalize('NFC').toLowerCase();

export function completionRange(context, automatic, wordPrefix = 3) {
  if (context.signal.aborted || (!context.explicit && !automatic)) return null;
  const { markdown, cursor, line, lineStart } = context;
  const offset = cursor - lineStart;
  const token = tokenEnd.exec(line.slice(Math.max(0, offset - 66), offset))?.[1];
  if (!token || token.length > 64) return null;
  const snippet = token.startsWith(';');
  const minimum = context.explicit ? (snippet ? 0 : 1) : snippet ? 1 : wordPrefix;
  if ([...(snippet ? token.slice(1) : token)].length < minimum) return null;
  const from = cursor - token.length;
  const visible = prose(markdown);
  if (visible.slice(from, cursor) !== token || (!snippet && !/\p{L}/u.test(token))) return null;
  const tail = visible.slice(cursor, lineStart + line.length);
  const suffix = (snippet ? /^[\p{L}\p{M}\p{N}_-]*/u : wordSuffix).exec(tail)[0];
  return { from, to: cursor + suffix.length, query: key(token), existing: key(token + suffix), snippet, visible };
}

export function dictionaryPath(value) {
  if (typeof value !== 'string') return '';
  const path = value.trim().replaceAll('\\', '/');
  return /\.md$/iu.test(path) && !/[:\u0000-\u001f]/u.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..') ? path : '';
}

export function parseDictionary(markdown) {
  const entries = new Map();
  for (const line of prose(markdown, (line) => line).split(/\r?\n/u)) {
    const entry = /^[-*+] +(.+)$/u.exec(line)?.[1].trim();
    if (!entry) continue;
    const separator = entry.indexOf(' => ');
    const label = (separator < 0 ? entry : entry.slice(0, separator)).trim().replace(/[ \t]+/gu, ' ');
    const snippet = separator >= 0;
    if (label.length > 100 || !(snippet ? snippetPattern : termPattern).test(label)) continue;
    const insert = snippet
      ? entry.slice(separator + 4).replace(/\\([n\\])/gu, (_, escape) => escape === 'n' ? '\n' : '\\')
      : label;
    if (!insert.trim() || insert.length > 4096) continue;
    entries.set(key(label), { label, insert, detail: snippet ? t('Snippet') : t('Project dictionary') });
    if (entries.size >= 2000) break;
  }
  return entries;
}

export function completionItems(range, dictionary, includeNoteWords) {
  const { query, existing, snippet, visible, from, to } = range;
  const items = [];
  const seen = new Set();
  for (const [name, item] of dictionary) {
    if (!name.startsWith(query) || name.startsWith(';') !== snippet || (!snippet && name === existing)) continue;
    items.push(item);
    seen.add(name);
    if (items.length === maxResults) return items;
  }
  if (snippet || !includeNoteWords) return items;

  const matches = new Map();
  for (const match of visible.matchAll(words)) {
    const label = match[0];
    if (label.length > 64 || (match.index >= from && match.index < to)) continue;
    const name = key(label);
    if (name === existing || seen.has(name) || !name.startsWith(query)) continue;
    const distance = Math.abs(match.index - from);
    const previous = matches.get(name);
    matches.set(name, {
      label: previous && previous.distance <= distance ? previous.label : label,
      count: (previous?.count ?? 0) + 1,
      distance: Math.min(previous?.distance ?? Infinity, distance),
    });
  }
  for (const { label } of [...matches.values()].sort((a, b) => b.count - a.count || a.distance - b.distance)) {
    items.push({ label, detail: t('Current note') });
    if (items.length === maxResults) break;
  }
  return items;
}
