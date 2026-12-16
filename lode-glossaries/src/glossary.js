import { Marked, Parser, TextRenderer } from 'marked';

const wikiLink = /^\[\[([^\]|\r\n]+?)(?:\\?\|([^\]\r\n]+))?\]\]/u;
const markdown = new Marked({
  extensions: [{
    name: 'wiki',
    level: 'inline',
    start: (source) => source.indexOf('[['),
    tokenizer(source) {
      const match = wikiLink.exec(source);
      if (match) return { type: 'wiki', raw: match[0], text: match[2]?.trim() || match[1].trim() };
    },
    renderer: (token) => token.text,
  }],
});
const parser = new Parser(markdown.defaults);
const textRenderer = new TextRenderer();

export function isReference(text) {
  const value = text.trim();
  return wikiLink.exec(value)?.[0] === value;
}

export function glossaryTarget(destination, sourcePath) {
  const hash = destination.indexOf('#');
  if (hash < 0) return null;
  const file = destination.slice(0, hash).trim();
  let heading = destination.slice(hash + 1);
  try { heading = decodeURIComponent(heading); } catch { /* A literal percent sign is valid. */ }
  heading = heading.trim();
  if (!heading || heading.startsWith('^') || (file && !file.startsWith('/'))) return null;

  let path = file ? file.slice(1) : sourcePath;
  if (!path || /[\\:\u0000-\u001f]/u.test(path) ||
      path.split('/').some((part) => !part || part === '.' || part === '..')) return null;
  if (!/\.md$/iu.test(path)) path += '.md';
  return { path, heading };
}

function headingKey(value) {
  return value.trim().normalize('NFC').toLowerCase();
}

function headingSlug(value) {
  return headingKey(value).replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/gu, '-');
}

export function findDefinition(source, heading) {
  const text = source.replace(/^\uFEFF/u, '');
  const frontmatter = /^---[ \t]*\r?\n((?:[^\r\n]*\r?\n)*?)(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u.exec(text);
  const body = frontmatter && (!frontmatter[1].trim() || /^[^\r\n]+:(?:[ \t]|$)/mu.test(frontmatter[1]))
    ? text.slice(frontmatter[0].length)
    : text;
  const tokens = markdown.lexer(body);
  const key = headingKey(heading);
  const slug = headingSlug(heading);
  let found = false;
  for (const token of tokens) {
    if (token.type === 'heading') {
      if (found) break;
      const title = parser.parseInline(token.tokens, textRenderer);
      found = headingKey(title) === key || Boolean(slug && headingSlug(title) === slug);
    } else if (found && token.type === 'paragraph') {
      const text = parser.parseInline(token.tokens, textRenderer).replace(/\s+/gu, ' ').trim();
      if (text) return text;
    }
  }
  return null;
}
