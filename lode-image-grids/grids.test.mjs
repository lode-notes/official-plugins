import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { t } from './src/translate.js';

const source = await readFile(new URL('./grids.js', import.meta.url), 'utf8');
const plugin = new Function('t', `${source}\nreturn ImageGrids;`)(t);

test('registers a block serializer and only offers editing on compatible hosts', () => {
  const registered = [];
  const context = {
    addStyle() {},
    markdown: {
      registerSerializer(id, serialize) {
        registered.push(id);
        assert.equal(serialize({ closed: false }), null);
        assert.equal(serialize({ closed: true, argument: 'unknown' }), null);
      },
      registerRenderHook(surface) { registered.push(surface); },
    },
    commands: {
      register(id, { available }) {
        registered.push(id);
        const note = { kind: 'note', view: 'source', selection: '![A](a.png)\n![B](b.png)' };
        assert.equal(available(note), true);
        assert.equal(available({ ...note, view: 'read' }), null);
        assert.equal(available({ ...note, selection: 'One\nTwo' }), null);
      },
    },
    editor: {},
  };
  plugin.activate(context);
  assert.deepEqual(registered.splice(0), ['grid']);
  plugin.activate({ ...context, editor: { capture() {} } });
  assert.deepEqual(registered, ['grid', 'create', 'live-preview']);
});

test('reorders only the matching grid body and preserves edge whitespace', () => {
  const first = '  ![A](<a b.png> "title")';
  const second = '![B](b.png)  ';
  const body = `\n${first}\n\n${second}\n`;
  const opening = '::: lode-tools.image-grids/grid';
  const markdown = `${opening}\n${body}\n:::\n`;
  const grid = { dataset: { gridBody: JSON.stringify(body) }, children: [], isConnected: true };
  const image = { querySelector: () => null, textContent: 'Image' };
  const buttons = [];
  for (const row of [first, second]) {
    const tile = new EventTarget();
    tile.querySelector = () => ({ ...image, textContent: row });
    tile.prepend = (button) => buttons.push(button);
    grid.children.push(tile);
  }
  grid.addEventListener = () => {};
  const pane = { querySelector: () => ({}) };
  const view = { state: { doc: { lineAt: () => ({ text: opening, to: opening.length }) } }, posAtDOM: () => 0 };
  let hook;
  let current = markdown;
  const edits = [];
  plugin.activate({
    document: {
      querySelectorAll: () => [pane],
      createElement: () => Object.assign(new EventTarget(), { setAttribute() {} }),
    },
    codeMirror: { view: { EditorView: { findFromDOM: () => view } } },
    addStyle() {},
    commands: { register() {} },
    editor: { capture: () => ({ path: 'note.md', markdown: current, apply: (changes) => edits.push(...changes) }) },
    markdown: { registerSerializer() {}, registerRenderHook: (_, mount) => { hook = mount; } },
  });
  hook({ querySelector: () => grid, closest: () => pane }, {
    scope: 'widget', path: 'note.md', signal: new AbortController().signal,
  });
  const pressRight = () => buttons[0].dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight' }));
  current = markdown.replace('b.png', 'changed.png');
  pressRight();
  assert.deepEqual(edits, []);
  current = markdown;
  pressRight();
  assert.deepEqual(edits, [{ from: opening.length + 1, to: opening.length + 1 + body.length, insert: `\n${second}\n\n${first}\n` }]);
});
