import { bareKeyPattern } from './library.js';

// Keep UTF-16 offsets stable so the masked text can also be used for editor suggestions.
const blank = (value) => value.replace(/[^\r\n]/g, ' ');
export function citationProse(markdown) {
  let fence;
  const body = markdown.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/mu,
    (match, offset) => offset === 0 ? blank(match) : match);
  return body.split('\n').map((line) => {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) {
      if (marker?.[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      return blank(line);
    }
    if (marker && (marker[1][0] === '~' || !marker[2].includes('\x60'))) {
      fence = marker[1];
      return blank(line);
    }
    return line;
  }).join('\n')
    .replace(/<!--[\s\S]*?(?:-->|$)/gu, blank)
    .replace(/(?<!\x60)(\x60+)(?!\x60)[\s\S]*?(?<!\x60)\1(?!\x60)/gu, blank)
    .replace(/\\[@\[\]]/gu, '~~')
    .replace(/<[^<>\r\n]+>/gu, blank)
    .replace(/\]\([^\r\n)]*\)/gu, (match) => ']' + blank(match.slice(1)));
}

const boundary = String.raw`(?<![\p{L}\p{N}_.@/])`;
const citation = new RegExp(`${boundary}@(?:\\{([^\\s{}]+)\\}|(${bareKeyPattern}))`, 'gu');

export function resolveCitations(markdown, references) {
  const cited = new Map();
  const missing = new Set();
  const prose = citationProse(markdown);
  // Within a citation group every @key is intentional. Outside a group, a
  // bare @word may be a mention, so only known keys or explicit @{keys} count.
  const groups = [...prose.matchAll(/\[[^\[\]\r\n]*\]/gu)];
  let group = 0;
  for (const match of prose.matchAll(citation)) {
    const key = match[1] ?? match[2];
    while (group < groups.length && groups[group].index + groups[group][0].length <= match.index) group++;
    if (references.has(key)) cited.set(key, references.get(key));
    else if (match[1] || (group < groups.length && groups[group].index < match.index)) missing.add(key);
  }
  return { cited, missing };
}

const completionTrigger = new RegExp(`${boundary}@(\\{?)([^\\s{}\\[\\](),;@]{0,256})$`, 'u');
const bareTail = new RegExp(`^${bareKeyPattern}`, 'u');

export function completionRange({ markdown, cursor, line, lineStart }) {
  const column = cursor - lineStart;
  if (!completionTrigger.test(line.slice(0, column))) return null;
  const prose = citationProse(markdown).slice(lineStart, lineStart + line.length);
  const trigger = completionTrigger.exec(prose.slice(0, column));
  if (!trigger) return null;
  const braced = trigger[1] === '{';
  const after = prose.slice(column);
  const tail = braced ? /^[^\s{}\[\](),;@]*\}?/u.exec(after)[0] : bareTail.exec('x' + after)[0].slice(1);
  return { from: lineStart + trigger.index + 1, to: cursor + tail.length, query: trigger[2], braced };
}
