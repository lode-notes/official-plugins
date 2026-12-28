import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completionItems, completionRange, dictionaryPath, parseDictionary } from './src/completions.js';
import { activateCompletions } from './src/writing-completions.js';

function context(marked, explicit = false, signal = new AbortController().signal) {
  const cursor = marked.indexOf('¦');
  assert.ok(cursor >= 0);
  const markdown = marked.replace('¦', '');
  const lineStart = markdown.lastIndexOf('\n', cursor - 1) + 1;
  const end = markdown.indexOf('\n', cursor);
  return { path: 'Draft.md', markdown, cursor, lineStart, line: markdown.slice(lineStart, end < 0 ? undefined : end), explicit, signal };
}

test('completes recurring current-note words and replaces the entire word at a UTF-16 cursor', () => {
  const input = context('Cacheable cacheable; cacheline\n\n😀 (cac¦he) stays here');
  const range = completionRange(input, true);
  assert.equal(input.markdown.slice(range.from, range.to), 'cache');
  assert.deepEqual(completionItems(range, new Map(), true), [
    { label: 'cacheable', detail: 'Current note' },
    { label: 'cacheline', detail: 'Current note' },
  ]);
  assert.deepEqual(completionItems(range, new Map(), false), []);
});

test('supports Unicode words, manual completion, and automatic character thresholds', () => {
  const input = context('Cafétéria, caféine\nca¦');
  assert.equal(completionRange(input, true), null);
  const range = completionRange({ ...input, explicit: true }, false);
  assert.deepEqual(completionItems(range, new Map(), true).map(({ label }) => label), ['caféine', 'Cafétéria']);
  assert.equal(completionRange(context('Documentation\ndoc¦'), false), null);
  assert.equal(completionRange(context('Testing\n' + 'a'.repeat(90) + '¦'), true), null);
  assert.equal(completionRange(context('cashflow\n$10 for cas¦'), true).query, 'cas');
});

test('keeps completions out of reserved markup and excludes marked-up words from the note source', () => {
  for (const marked of [
    '---\ntitle: wor¦\n---', '~~~js\nwor¦\n~~~', '> ' + '~~~\n> wor¦\n> ~~~',
    'An ' + '`' + 'inline wor¦d' + '`', 'Math $$\n\n$$\nwor¦\n$$', 'Math $x + wor¦d$',
    '[[wor¦d]]', '[Topic](wor¦d.md)', '#wor¦d', '@wor¦d', '/wor¦d', 'https://example.com/wor¦d',
  ]) assert.equal(completionRange(context(marked), true), null, marked);
  const range = completionRange(context('wordsmith [[workbook]]\n~~~\nworkstation\n~~~\nwor¦'), true);
  assert.deepEqual(completionItems(range, new Map(), true), [{ label: 'wordsmith', detail: 'Current note' }]);
});

test('reads plain dictionary terms and expands explicit snippet triggers', () => {
  const dictionary = parseDictionary([
    '# Writing dictionary', '- Customer discovery', '- customer', '- ;adr => ## Decision\\n\\n## Context',
    '- ;path => C:\\\\notes', '- ;empty => ', '- ;alias => ' + 'x'.repeat(4097),
    '~~~', '- confidential example', '~~~',
  ].join('\r\n'));
  assert.deepEqual([...dictionary.keys()], ['customer discovery', 'customer', ';adr', ';path']);
  const terms = completionRange(context('We discussed cus¦'), true);
  assert.deepEqual(completionItems(terms, dictionary, true).map(({ insert }) => insert), ['Customer discovery', 'customer']);
  const snippets = completionRange(context('😀 ;a¦dr'), true);
  assert.equal(snippets.to - snippets.from, 4);
  assert.deepEqual(completionItems(snippets, dictionary, true), [
    { label: ';adr', insert: '## Decision\n\n## Context', detail: 'Snippet' },
  ]);
  assert.equal(completionRange(context(';¦'), true), null);
  assert.equal(completionItems(completionRange(context(';¦', true), true), dictionary, true).length, 2);
  assert.equal(dictionary.get(';path').insert, 'C:\\notes');
  assert.equal(dictionaryPath('Reference\\Writing Dictionary.md'), 'Reference/Writing Dictionary.md');
  for (const path of ['../Words.md', 'Words/../Words.md', '/Words.md', 'C:/Words.md', '\\\\server\\Words.md', 'Words.txt']) {
    assert.equal(dictionaryPath(path), '');
  }
});

test('registers with the host, shares in-flight reads, and drops aborted or stale requests', async () => {
  const controller = new AbortController();
  const request = new AbortController();
  const { promise, resolve } = Promise.withResolvers();
  let provide;
  const cleanup = () => {};
  let reads = 0;
  const api = {
    signal: controller.signal,
    settings: { 'dictionary-path': 'Words.md' },
    files: { read: async (path) => {
      assert.equal(path, 'Words.md');
      reads++;
      return promise;
    } },
    editor: { registerSuggestions(id, callback) {
      assert.equal(id, 'writing');
      provide = callback;
      return cleanup;
    } },
  };
  assert.equal(activateCompletions(api), cleanup);
  const aborted = provide(context('cust¦', false, request.signal));
  const active = provide(context('cust¦'));
  request.abort();
  resolve(new TextEncoder().encode('- Customer discovery'));
  assert.equal(await aborted, null);
  assert.deepEqual((await active).items, [{ label: 'Customer discovery', insert: 'Customer discovery', detail: 'Project dictionary' }]);
  assert.equal(reads, 1);
  const stale = provide(context('cust¦'));
  api.settings['dictionary-path'] = '';
  assert.equal(await stale, null);
  const pending = provide(context('Customer\ncust¦'));
  api.settings.completions = false;
  assert.equal(await pending, null);
  assert.equal(await provide(context('Customer\ncust¦', true)), null);
  api.settings.completions = true;
  assert.deepEqual((await provide(context('Customer\ncust¦'))).items, [{ label: 'Customer', detail: 'Current note' }]);
  api.settings['word-prefix'] = '5';
  assert.equal(await provide(context('Customer\ncust¦')), null);
  assert.equal((await provide(context('Customer\nc¦', true))).items[0].label, 'Customer');
  api.settings['word-prefix'] = '2';
  assert.equal((await provide(context('Customer\ncu¦'))).items[0].label, 'Customer');
  controller.abort();
  assert.equal(await provide(context('Customer\ncust¦')), null);
});

test('an unreadable dictionary leaves current-note completion available', async () => {
  let provide;
  activateCompletions({
    signal: new AbortController().signal,
    settings: { 'dictionary-path': 'Missing.md' },
    files: { read: async () => { throw new Error('Missing file'); } },
    editor: { registerSuggestions(_id, callback) { provide = callback; } },
  });
  assert.deepEqual((await provide(context('Customer\ncust¦'))).items, [{ label: 'Customer', detail: 'Current note' }]);
});
