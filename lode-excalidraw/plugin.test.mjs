import assert from 'node:assert/strict';
import { test } from 'node:test';
import LZString from 'lz-string';
import { replaceDrawing } from './src/drawing-file.ts';
import { drawingTarget, embedLink, resolveDrawing } from './src/paths.ts';
import { drawingImageLinks, readDrawing, writeDrawing } from './src/scene.ts';

const rectangle = { id: 'rect', type: 'rectangle', x: 10, y: 24, width: 120, height: 80 };
const scene = JSON.stringify({ type: 'excalidraw', version: 2, elements: [rectangle], appState: { theme: 'dark' } });

test('loads plain, uncompressed, and compressed Excalidraw scenes', () => {
  const compressed = LZString.compressToBase64(scene).match(/.{1,25}/g).join('\r\n\r\n');
  const note = '---\nexcalidraw-plugin: parsed\n---\n\n## Text Elements\n\n%%\n## Drawing\n';
  for (const [path, input] of [
    ['Drawing.excalidraw', '\uFEFF' + scene],
    ['Drawing.excalidraw.md', note + '```json\n' + scene + '\n```\n%%\n'],
    ['Drawing.EXCALIDRAW.MD', '# Drawing\r\n\r\n```compressed-json\r\n' + compressed + '\r\n```'],
  ]) {
    assert.deepEqual(readDrawing(path, input).elements, [rectangle]);
    assert.equal(readDrawing(path, input).appState.theme, 'dark');
  }
});

test('keeps embedded images and ignores external file URLs', () => {
  const contents = JSON.stringify({ elements: [], files: {
    local: { dataURL: 'data:image/png;base64,AAAA' }, external: { dataURL: 'https://example.com/image.png' },
  } });
  assert.deepEqual(Object.keys(readDrawing('Drawing.excalidraw', contents).files), ['local']);
});

test('writing a scene preserves extra metadata and referenced images', () => {
  const previous = {
    type: 'excalidraw',
    version: 2,
    projectMetadata: { label: 'Plan' },
    appState: { theme: 'dark', viewBackgroundColor: '#fff', extra: 4 },
    files: {
      linked: { dataURL: 'https://example.com/linked.png' },
      replaced: { dataURL: 'data:image/png;base64,AAAA' },
      removed: { dataURL: 'data:image/png;base64,AAAA' },
    },
  };
  const edited = {
    type: 'excalidraw',
    version: 2,
    elements: [rectangle, ...['linked', 'replaced'].map((id) => ({ type: 'image', id, fileId: id }))],
    appState: { viewBackgroundColor: '#abc' },
    files: { replaced: { dataURL: 'data:image/png;base64,BBBB' } },
  };
  const json = writeDrawing(JSON.stringify(edited), previous, 'light');
  const saved = JSON.parse(json);
  assert.deepEqual(saved.projectMetadata, previous.projectMetadata);
  assert.deepEqual(saved.appState, { theme: 'light', viewBackgroundColor: '#abc', extra: 4 });
  assert.deepEqual(saved.elements, edited.elements);
  assert.deepEqual(saved.files, { linked: previous.files.linked, replaced: edited.files.replaced });
  assert.deepEqual(Object.keys(readDrawing('Plan.excalidraw', json).files), ['replaced']);
});

test('detects same-size external edits even when the attachment stamp is unchanged', async () => {
  const encoder = new TextEncoder();
  const initial = encoder.encode('{"elements":[]}\n');
  const source = { file: { path: 'Plan.excalidraw', size: initial.length, stamp: 'initial' }, bytes: initial };
  const edited = '{"elements":[{"id":"n","type":"rectangle"}]}\n';
  const changed = encoder.encode('{"elements":[ ]}');
  assert.equal(initial.length, changed.length);
  const signal = new AbortController().signal;
  await assert.rejects(() => replaceDrawing({
    read: async () => changed,
    replace: async () => assert.fail('A conflicting file was replaced'),
  }, source, edited, signal), /drawing changed on disk/);

  const saved = await replaceDrawing({
    read: async (file) => {
      assert.equal(file, source.file);
      return initial;
    },
    replace: async (file, content) => {
      assert.equal(file, source.file);
      assert.equal(await content.text(), edited);
      return { ...file, size: content.size, stamp: 'saved' };
    },
  }, source, edited, signal);
  assert.equal(saved.file.stamp, 'saved');
  assert.deepEqual(saved.bytes, encoder.encode(edited));
});

test('reads vault image references only from the Obsidian Embedded Files section', () => {
  assert.deepEqual(drawingImageLinks('# Text Elements\nother: [[Note]]\n\n## Embedded Files\n' +
    'image-1: [[Images/Map.png|300]]\nremote: https://example.com/image.png\n\n%%\n## Drawing\n'),
  [{ id: 'image-1', path: 'Images/Map.png' }]);
});

test('reports broken drawing files', () => {
  assert.throws(() => readDrawing('Broken.excalidraw.md', 'A note'), /missing its Drawing block/);
  assert.throws(() => readDrawing('Broken.excalidraw.md', '## Drawing\n```compressed-json\n??\n```'), /invalid compressed data/);
  assert.throws(() => readDrawing('Broken.excalidraw', '{"type":"excalidrawlib","elements":[]}'), /does not contain/);
  assert.throws(() => readDrawing('Broken.excalidraw', '{"elements":[null]}'), /invalid element/);
});

test('follows local paths and Obsidian wikilinks without picking an ambiguous drawing', () => {
  const paths = ['Planning/Map.excalidraw', 'Archive/Map.excalidraw', 'Maps/Road Map.excalidraw.md'];
  assert.equal(resolveDrawing(paths, 'Planning/Note.md', 'Map.excalidraw', true), paths[0]);
  assert.equal(resolveDrawing(paths, 'Note.md', 'Map.excalidraw', true), undefined);
  assert.equal(resolveDrawing(paths, 'Note.md', '/Archive/Map.excalidraw', true), paths[1]);
  assert.equal(resolveDrawing(paths, 'Note.md', 'Road Map.excalidraw', true), paths[2]);
  assert.equal(resolveDrawing(paths, 'Planning/Note.md', '../Maps/Road Map.excalidraw.md', false), paths[2]);
  assert.equal(drawingTarget('/Maps/Road%20Map.excalidraw.md#Drawing', false), '/Maps/Road Map.excalidraw.md');
  for (const target of ['https://example.com/a.excalidraw', '//example.com/a.excalidraw', 'C:\\a.excalidraw', 'Note.md']) {
    assert.equal(drawingTarget(target, false), undefined);
  }
});

test('copyable embed links handle reserved characters in existing filenames', () => {
  const path = 'Maps/Plan (#2] 100%.excalidraw';
  const link = embedLink(path);
  assert.equal(link, '![](/Maps/Plan%20%28%232%5D%20100%25.excalidraw)');
  assert.equal(drawingTarget(link.slice(4, -1), false), '/' + path);
  assert.equal(embedLink('Maps/Plan.excalidraw'), '![[/Maps/Plan.excalidraw]]');
});
