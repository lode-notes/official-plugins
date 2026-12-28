import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { completionRange, resolveCitations } from './src/citations.js';
import { parseLibrary } from './src/library.js';
import { activate } from './src/webview.js';

const input = [
  { id: 'original-1', 'citation-key': 'turing1950', type: 'article-journal', title: 'Computing machinery and intelligence',
    author: [{ family: 'Turing', given: 'Alan' }], issued: { 'date-parts': [[1950, 10]] },
    'container-title': 'Mind', DOI: '10.1093/mind/LIX.236.433' },
  { id: 'https://zotero.org/users/0/items/ABCD2345', type: 'book', title: 'Café <i>Ω</i>',
    editor: [{ literal: 'Éditions Exemple' }], publisher: 'Example Press' },
  { id: '君2026', type: 'book', title: '[Metadata] <script>unsafe</script>' },
];
const data = JSON.stringify(input);
const urlKey = input[1].id;

test('resolves Pandoc citation groups in order and skips non-prose', () => {
  const note = [
    '---', 'draft: "[@metadata]"', '---',
    `Résumé [see @{${urlKey}}, p. 4; -@turing1950; @missing] followed by @turing1950.`,
    '[@君2026] and name@domain.example and @mention.',
    'Escaped \\@turing1950 and \x60[@code]\x60.',
    '~~~md', '[@fenced]', '~~~',
    '<!-- [@comment] -->', '[a link](https://x.example/@link)',
  ].join('\n');
  const { cited, missing } = resolveCitations(note, parseLibrary(data));
  assert.deepEqual([...cited.keys()], [urlKey, 'turing1950', '君2026']);
  assert.deepEqual([...missing], ['missing']);
});

function editorContext(input, signal = new AbortController().signal) {
  const cursor = input.indexOf('│');
  const markdown = input.replace('│', '');
  const lineStart = markdown.lastIndexOf('\n', cursor - 1) + 1;
  const line = markdown.slice(lineStart).split('\n')[0];
  return { markdown, cursor, line, lineStart, signal };
}

test('uses UTF-16 offsets and replaces the whole token on either side of the caret', () => {
  const context = editorContext('Heading\n😀 [@tu│ring1950, p. 4]');
  const range = completionRange(context);
  assert.deepEqual(range, { from: 13, to: 23, query: 'tu', braced: false });
  const braced = editorContext('[@{http│s://example.com}]');
  const { from, to, query } = completionRange(braced);
  assert.equal(braced.markdown.slice(from, to), '{https://example.com}');
  assert.equal(query, 'http');
  for (const note of ['x@y│', '\x60[@tu│]\x60', '~~~\n[@tu│]\n~~~', '\\@tu│', '<!-- [@tu│] -->']) {
    assert.equal(completionRange(editorContext(note)), null, note);
  }
});

test('loads suggestions on demand, matches metadata and inserts valid keys', async () => {
  const lifetime = new AbortController();
  let provide;
  let reads = 0;
  const api = {
    signal: lifetime.signal,
    settings: { 'library-path': 'Refs/Zotero.json' },
    editor: { registerSuggestions(id, handler) { assert.equal(id, 'zotero-citations'); provide = handler; } },
    files: {
      attachmentVersion: async (path) => { assert.equal(path, 'Refs/Zotero.json'); return 'v1'; },
      read: async () => { reads++; return new TextEncoder().encode(data); },
    },
  };
  activate(api);
  assert.equal(await provide(editorContext('No citation│')), null);
  api.settings['automatic-suggestions'] = false;
  assert.equal(await provide(editorContext('[@tu│]')), null);
  assert.equal(reads, 0);
  const manual = await provide({ ...editorContext('[@tu│]'), explicit: true });
  assert.equal(manual.items[0].insert, 'turing1950');
  api.settings['automatic-suggestions'] = true;
  const [title, author, year] = await Promise.all(['Computing', 'Éditions', '1950'].map((term) =>
    provide(editorContext(`[@${term}│]`))));
  assert.equal(title.items[0].insert, 'turing1950');
  assert.equal(author.items[0].insert, `{${urlKey}}`);
  assert.equal(year.items[0].insert, 'turing1950');
  assert.equal(reads, 1);
  lifetime.abort();
  assert.equal(await provide(editorContext('[@│]')), null);
});

test('reports malformed exports and duplicate keys', () => {
  assert.throws(() => parseLibrary('{'), /not valid/);
  assert.throws(() => parseLibrary('{"items":[]}'), /Export your Zotero library/);
  assert.throws(() => parseLibrary('[{"type":"book"}]'), /missing a usable citation key/);
  assert.throws(() => parseLibrary(JSON.stringify([input[0], input[0]])), /Duplicate Zotero citation key/);
});

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./src/index.js', import.meta.url))],
  bundle: true, format: 'iife', globalName: 'LodePlugin', write: false,
});
const sandbox = {};
runInNewContext(outputFiles[0].text, sandbox);
const commands = sandbox.LodePlugin.default.commands;
const source = Buffer.from(data);
const note = `[@turing1950; @{${urlKey}}; @turing1950; @君2026; @missing]`;

function commandFixture() {
  const writes = new Map();
  const notices = [];
  let staged;
  const context = {
    settings: { 'library-path': 'zotero.json' },
    workspace: { getContext: async () => ({ activeNote: 'Other.md', targetNote: 'Research/Notes.md' }) },
    notes: {
      read: async (path) => { assert.equal(path, 'Research/Notes.md'); return note; },
      create: async (path, markdown) => { assert.equal(writes.has(path), false); writes.set(path, markdown); },
    },
    files: { stat: async (path) => writes.has(path) ? { path } : null },
    attachments: {
      readChunk: async (path, offset, limit, version) => {
        assert.equal(path, 'zotero.json');
        assert.equal(limit, 128 * 1024);
        if (offset) assert.equal(version, 'v1');
        const split = source.indexOf(Buffer.from('é')) + 1;
        const end = offset ? source.length : split;
        return { data: source.subarray(offset, end).toString('base64'),
          size: source.length, version: 'v1', nextOffset: offset ? null : end };
      },
      beginWrite: async (path, expected) => { assert.equal(expected, undefined); staged = { path, chunks: [] }; },
      writeChunk: async (part) => { staged.chunks.push(Buffer.from(part, 'base64')); },
      finishWrite: async () => { writes.set(staged.path, Buffer.concat(staged.chunks).toString('utf8')); },
    },
    notice: async (message) => { notices.push(message); },
  };
  return { context, writes, notices };
}

test('sandbox commands export cited items using the target note and preserve existing files', async () => {
  assert.deepEqual(Object.keys(commands), manifest.commands.map(({ id }) => id));
  const { context, writes, notices } = commandFixture();
  writes.set('Research/Notes.bibliography.md', 'Existing');
  await commands['export-markdown'](context);
  assert.equal(writes.get('Research/Notes.bibliography.md'), 'Existing');
  const markdown = writes.get('Research/Notes.bibliography (2).md');
  assert.match(markdown, /Alan Turing/);
  assert.match(markdown, /Café Ω/);
  assert.match(markdown, /\\<script\\>/);
  await commands['export-csl-json'](context);
  const json = JSON.parse(writes.get('Research/Notes.bibliography.json'));
  assert.deepEqual(json, input.map((item) => ({ ...item, id: item['citation-key'] ?? item.id })));
  assert.match(notices[1], /Exported 3 references.*1 unresolved key was skipped/);
});

test('sandbox commands report unresolved citations and failed reads without writing', async () => {
  const { context, writes, notices } = commandFixture();
  context.notes.read = async () => '[@missing]';
  await commands['export-csl-json'](context);
  assert.match(notices[0], /No matching Zotero references for missing/);
  context.attachments.readChunk = async () => { throw new Error('denied'); };
  await commands['export-markdown'](context);
  assert.match(notices[1], /Check the project path and attachment read access/);
  assert.equal(writes.size, 0);
});
