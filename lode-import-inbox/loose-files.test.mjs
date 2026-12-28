import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { mountBrowser } from './src/loose-files/browser.js';
import { readPreferences, writePreferences } from './src/loose-files/preferences.js';
import { activate } from './src/loose-files/webview.js';

const settle = () => new Promise(setImmediate);

function browserFixture({ denied = false } = {}) {
  const { document } = parseHTML('<html><body></body></html>');
  const controller = new AbortController();
  const preferences = { location: null, pins: [] };
  const history = { entries: [null], index: 0 };
  const calls = [];
  const source = '<img src="https://invalid.example/"><script>alert(1)</script>';
  const grant = { id: 'folder', name: 'Reference', access: 'read' };
  const rootEntries = [
    { name: 'Guides', kind: 'folder' },
    ...Array.from({ length: 99 }, (_, index) => ({ name: `file-${index}.txt`, kind: 'file' })),
    { name: 'readme.md', kind: 'file' },
  ];
  let granted = false;
  const dispose = mountBrowser(document.body, {
    signal: controller.signal, preferences, history, save() {},
    api: {
      files: { mounts: {
        list: async () => granted ? [grant] : [],
        async request(access) {
          calls.push(['request', access]);
          if (denied) return null;
          granted = true;
          return grant;
        },
        async open(id) {
          assert.equal(id, grant.id);
          return {
            async list(folder, offset, size) {
              calls.push(['list', folder, offset, size]);
              return folder ? [] : rootEntries.slice(offset, offset + size);
            },
            async read(path) {
              assert.equal(path, 'readme.md');
              return new TextEncoder().encode(source);
            },
            close() { calls.push(['close']); },
          };
        },
      } },
      projectFiles: {
        async importFile(folder, file) {
          calls.push(['import', folder, file.name, await file.text()]);
          return 'readme (2).md';
        },
      },
    },
  });
  const press = async (name) => {
    const button = [...document.querySelectorAll('button')].find((node) =>
      (node.getAttribute('aria-label') ?? node.textContent) === name);
    assert(button, `Missing button: ${name}`);
    button.click();
    await settle();
  };
  return { document, press, calls, preferences, source, dispose: () => { controller.abort(); dispose(); } };
}

test('folder chooser, paged listings, pins, and history use only the read-only grant', async () => {
  const { document, press, calls, preferences, dispose } = browserFixture();
  await settle();
  await press('Choose folder…');
  assert.deepEqual(calls, [['request', 'read'], ['list', '', 0, 100], ['close']]);
  assert.equal(document.querySelectorAll('li').length, 100);
  await press('Load more');
  assert.deepEqual(calls.slice(-2), [['list', '', 100, 100], ['close']]);
  assert.equal(document.querySelectorAll('li').length, 101);
  await press('Open folder Guides');
  await press('Pin location');
  assert.deepEqual(preferences.pins, [{ id: 'folder', folder: 'Guides' }]);
  await press('Back');
  assert.equal(document.querySelector('h2').textContent, 'Reference');
  await press('Forward');
  assert.equal(document.querySelector('h2').textContent, 'Reference/Guides');
  await press('Up');
  await press('Reference/Guides');
  await press('Unpin location');
  assert.deepEqual(preferences.pins, []);
  dispose();
});

test('Open previews text safely and Import a Copy sends the original bytes to the project', async () => {
  const { document, press, calls, source, dispose } = browserFixture();
  await settle();
  await press('Choose folder…');
  await press('Load more');
  await press('Open readme.md');
  assert.equal(document.querySelector('pre').textContent, source);
  assert.equal(document.querySelector('img, script'), null);
  await press('Import a copy of readme.md');
  assert.deepEqual(calls.slice(-2), [['close'], ['import', '', 'readme.md', source]]);
  assert.equal(document.querySelector('[role="status"]').textContent, 'Imported readme (2).md');
  dispose();
});

test('a declined folder grant does not change location or open any handle', async () => {
  const { document, press, calls, preferences, dispose } = browserFixture({ denied: true });
  await settle();
  await press('Choose folder…');
  assert.deepEqual(calls, [['request', 'read']]);
  assert.equal(document.querySelector('h2').textContent, 'Saved folders');
  assert.equal(preferences.location, null);
  dispose();
});

test('the pane restores beside the editor, avoids duplicates, and remembers explicit close', async (context) => {
  const storage = new Map();
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => { storage.set(key, value); },
  } });
  context.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  });
  const project = 'project-one';
  const saved = { open: true, location: { id: 'folder', folder: 'Guides' }, pins: [] };
  writePreferences(project, saved);
  const calls = [];
  let command;
  let listener;
  let views = [];
  const panes = [{ tabs: [{ path: 'Editor.md' }] }, { tabs: [] }];
  const api = {
    platform: 'desktop', project, signal: new AbortController().signal,
    files: { mounts: {} }, windows: { current: () => ({ kind: 'main' }) },
    addStyle() {},
    commands: { register(_id, value) { command = value; } },
    workspace: {
      registerViewType() {},
      getPanes: () => ({ panes, focusedPane: 0 }),
      getViews: () => views,
      onPaneChange(receive) { listener = receive; receive(); },
      async createView(id, { pane }) {
        calls.push(['create', id, pane]);
        const view = { async focus() { calls.push(['focus view']); return true; } };
        views = [view];
        listener();
        return view;
      },
      async focusPane(pane) { calls.push(['focus pane', pane]); },
    },
  };
  activate(api);
  await settle();
  assert.deepEqual(calls, [['create', 'folder-browser', 1], ['focus pane', 0]]);
  await command.run();
  assert.deepEqual(calls.at(-1), ['focus view']);
  views = [];
  listener();
  assert.deepEqual(readPreferences(project), { ...saved, open: false });
  assert.equal(readPreferences('project-two').location, null);
});
