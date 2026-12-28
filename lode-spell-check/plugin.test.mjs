import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { maxPluginPackageBytes } from '../shared/package-size.mjs';
import { misspellings } from './src/spelling.js';

function document(text) {
  return {
    line: () => ({ text: text.split('\n', 1)[0] }),
    sliceString: (from, to) => text.slice(from, to),
  };
}

test('checks complete visible words and preserves UTF-16 offsets around Markdown syntax', () => {
  const text = 'start\n🦉 cafe\u0301 `typpo` [corect](https://example.test) clipped';
  const doc = document(text);
  const node = (name, from, to) => ({ name, from: text.indexOf(from), to: text.indexOf(to) + to.length });
  const nodes = [node('InlineCode', '`typpo`', '`typpo`'), node('URL', 'https:', '.test')];
  const tree = { length: text.length, iterate: ({ enter }) => nodes.forEach(enter) };
  const inspected = [];
  const segmenter = new Intl.Segmenter('fr', { granularity: 'word' });
  const result = misspellings(doc, [{ from: 2, to: text.length - 2 }], tree, 0, segmenter, (word) => {
    inspected.push(word);
    return word === 'café';
  });
  assert.deepEqual(inspected, ['café', 'corect']);
  assert.deepEqual(result, [{ from: text.indexOf('corect'), to: text.indexOf('corect') + 6 }]);
});

test('the packaged writing tools run together and release the spelling dictionary on switch or disable', async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('build.mjs', import.meta.url))]);
  const dist = new URL('dist/', import.meta.url);
  const catalog = JSON.parse(readFileSync(new URL('catalog-entry.json', dist), 'utf8'));
  const bytes = readFileSync(new URL(catalog.asset, dist));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), catalog.sha256);
  assert.ok(bytes.length <= maxPluginPackageBytes);
  const { manifest, webview } = JSON.parse(bytes);
  assert.equal(manifest.id, 'lode-tools.spell-check');
  assert.equal(manifest.name, 'Lode Writing Tools');
  assert.deepEqual(manifest.platforms, ['desktop']);
  assert.deepEqual(manifest.permissions, ['app:trusted', 'editor:extensions', 'editor:read', 'editor:write']);

  // Match the native loader, which hands the trusted entry point its shared editor modules.
  const { activate } = new Function(`${webview}\nreturn LodeWebviewPlugin;`)();
  const controller = new AbortController();
  const pages = new Map();
  const stored = new Map([['lode-tools.spell-check.personal-words.v1', 'Priorword']]);
  const window = new EventTarget();
  window.localStorage = {
    getItem: (key) => stored.get(key),
    setItem: (key, value) => stored.set(key, value),
  };
  const documentFixture = {
    defaultView: window,
    createElement: () => ({
      children: [],
      append(...children) { this.children.push(...children); },
      setAttribute() {},
    }),
  };
  function mount(id, context) {
    const root = documentFixture.createElement();
    root.ownerDocument = documentFixture;
    pages.get(id).mount(root, context);
    return root.children[0];
  }
  let listener, extension, provide;
  const settings = { language: 'System default', 'dictionary-path': 'Words.md' };
  const disposeSuggestions = () => { provide = undefined; };
  const cleanup = activate({
    document: documentFixture,
    settings,
    signal: controller.signal,
    files: { async read(path) {
      assert.equal(path, 'Words.md');
      return new TextEncoder().encode('- ;adr => ## Decision');
    } },
    editor: { registerSuggestions(id, callback) {
      assert.equal(id, 'writing');
      provide = callback;
      return disposeSuggestions;
    } },
    settingsPages: { register: (id, page) => { pages.set(id, page); } },
    addStyle() {},
    onDispose: (cleanup) => controller.signal.addEventListener('abort', cleanup),
    codeMirror: {
      state: { Prec: { high: (entry) => entry } },
      view: {
        Decoration: { mark: () => ({ range: (from, to) => ({ from, to }) }), set: (ranges) => ranges },
        EditorView: { contentAttributes: { of: (attrs) => attrs }, baseTheme: (theme) => theme },
        ViewPlugin: { fromClass: (View) => View },
      },
      language: { syntaxTree: (state) => ({ length: state.length, iterate() {} }) },
      register: (value) => {
        extension = value;
        return () => { extension = undefined; };
      },
    },
  });
  const status = mount('dictionary-status', {
    getValues: () => ({ language: 'System default' }),
    onChange: (callback) => { listener = callback; return () => {}; },
  });
  assert.equal(extension, undefined);
  assert.match(status.textContent, /system spell checker/i);

  function markedWords(text) {
    const view = { state: { doc: document(text), length: text.length }, visibleRanges: [{ from: 0, to: text.length }] };
    return new extension[2](view).decorations.map(({ from, to }) => text.slice(from, to));
  }

  const examples = [
    ['English (US)', 'color', 'colorr'],
    ['English (UK)', 'colour', 'colourr'],
    ['Español', 'mañana', 'mañannaa'],
    ['Français', 'écriture', 'écriturre'],
  ];
  for (const [language, correct, incorrect] of examples) {
    await listener({ language });
    assert.equal(status.textContent, `Checking spelling in ${language}.`);
    assert.equal(extension[0].spellcheck, 'false');
    assert.deepEqual(markedWords(`${correct} ${incorrect}`), [incorrect]);
  }

  await listener({ language: 'English (US)' });
  assert.deepEqual(markedWords('Priorword colorr'), ['colorr']);
  const request = { path: 'Draft.md', markdown: ';adr', cursor: 4, lineStart: 0, line: ';adr', explicit: true, signal: controller.signal };
  assert.deepEqual((await provide(request)).items, [{ label: ';adr', insert: '## Decision', detail: 'Snippet' }]);
  settings.completions = false;
  assert.equal(await provide(request), null);
  const text = "color zhyllium Q'Elyra Joze\u0301ra colorr";
  assert.deepEqual(markedWords(text), ['zhyllium', "Q'Elyra", 'Joze\u0301ra', 'colorr']);
  const form = mount('personal-words');
  const field = form.children[0].children[1];
  const result = form.children[1].children[1];
  const submit = () => form.onsubmit({ preventDefault() {} });
  field.value = ' Zhyllium \nQ’Elyra\nJozéra\nzhyllium\n';
  submit();
  assert.equal(result.textContent, 'Word list saved.');
  assert.equal(field.value, 'Zhyllium\nQ’Elyra\nJozéra');
  assert.deepEqual([...stored.values()], [field.value]);
  assert.deepEqual(markedWords(text), ['colorr']);

  field.value = 'two words';
  submit();
  assert.match(result.textContent, /line 1/);
  assert.deepEqual(markedWords(text), ['colorr']);
  await listener({ language: 'Français' });
  assert.deepEqual(markedWords("écriture zhyllium Q'Elyra Joze\u0301ra écriturre"), ['écriturre']);

  field.value = '';
  submit();
  assert.deepEqual(markedWords('écriture zhyllium'), ['zhyllium']);

  await listener({ language: 'System default' });
  assert.equal(extension, undefined);
  const slow = listener({ language: 'Français' });
  await listener({ language: 'Español' });
  await slow;
  assert.equal(status.textContent, 'Checking spelling in Español.');
  controller.abort();
  assert.equal(extension, undefined);
  assert.equal(await provide(request), null);
  assert.equal(cleanup, disposeSuggestions);
  cleanup();
  assert.equal(provide, undefined);
});
