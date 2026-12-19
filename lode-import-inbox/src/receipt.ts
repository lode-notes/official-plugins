import { isMap, isScalar, parseDocument } from 'yaml';
import { fileName, parentPath } from '../../shared/project-workflows.ts';
import type { InboxDraft, InboxFormat } from './model.ts';

function frontmatter(source: string) {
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


function relativePath(source: string, target: string) {
  const folder = parentPath(source);
  const directories = folder ? folder.split('/') : [];
  const segments = target.split('/');
  let shared = 0;
  while (shared < directories.length && directories[shared] === segments[shared]) shared++;
  return [...Array<string>(directories.length - shared).fill('..'), ...segments.slice(shared)].join('/');
}

function encodePath(path: string) {
  return path.split('/').map((part) => encodeURIComponent(part).replace(/[!'()*]/g,
    (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase())).join('/');
}

function markdownFileLink(from: string, to: string, label: string) {
  return '[' + escapeMarkdownLabel(label) + '](' + encodePath(relativePath(from, to)) + ')';
}

const escapeMarkdownLabel = (label: string) => label.replace(/\s*[\r\n]+\s*/g, ' ')
  .replace(/[\\\[\]_*\x60<>&~=$%|^]/g, '\\$&');

const fingerprintKey = 'lode_import_fingerprint';
const fingerprintPattern = /^[\da-f]{64}$/u;

export function inboxFingerprint(source: string) {
  if (!source.includes(fingerprintKey)) return;
  const header = frontmatter(source);
  if (!header) return;
  const document = parseDocument(header.text, { logLevel: 'silent' });
  if (document.errors.length || !isMap(document.contents)) return;
  const key: unknown = document.get(fingerprintKey);
  return typeof key === 'string' && fingerprintPattern.test(key) ? key : undefined;
}

export function importedInboxNote(draft: InboxDraft, output: string, source: string, format: InboxFormat, fingerprint: string) {
  if (!fingerprintPattern.test(fingerprint)) throw new Error('This draft has no valid source fingerprint.');
  const markdown = draft.markdown.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  const header = frontmatter(markdown);
  const document = parseDocument(header?.text ?? '{}', { logLevel: 'silent' });
  if (document.errors.length || document.contents && !isMap(document.contents) &&
      !(isScalar(document.contents) && document.contents.value === null)) {
    throw new Error('Fix the draft’s YAML frontmatter before importing.');
  }
  if (isMap(document.contents) && !header) document.contents.flow = false;
  document.set(fingerprintKey, fingerprint);
  if (draft.includeMetadata) {
    const fields = { ...draft.metadata, sourcePath: source };
    for (const [name, value] of Object.entries(fields)) {
      if (!(typeof value === 'number' && Number.isFinite(value)) && !(typeof value === 'string' && value.trim())) continue;
      const key = 'import_' + name.replace(/[A-Z]/gu, (letter) => '_' + letter.toLowerCase());
      document.set(key, typeof value === 'string' ? value.trim().slice(0, 1200) : value);
    }
  }
  const body = markdown.slice(header?.end ?? 0).replace(/^(?:[ \t]*\n)+/u, '').trimEnd();
  const original = draft.linkOriginal ? (format === 'image' ? '!' : '') + markdownFileLink(output, source, fileName(source)) : '';
  return '---\n' + document.toString({ lineWidth: 0 }) + '---\n\n' +
    [body || '# ' + draft.title.trim(), original].filter(Boolean).join('\n\n') + '\n';
}
