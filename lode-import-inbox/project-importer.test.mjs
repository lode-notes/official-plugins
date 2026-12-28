import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { strToU8, zipSync } from 'fflate';
import { parseExport } from './src/project-importer/formats.js';
import { importPanel } from './src/project-importer/plugin.js';

const keepJson = (value) => strToU8(JSON.stringify(value));

test('an ENEX export keeps properties, formatted text, checkboxes, duplicate titles, and media', () => {
  const exportXml = '<!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">' +
    '<en-export><note><title>Travel &amp; work</title><content><![CDATA[<en-note><div><b>Train</b></div>' +
    '<div><en-todo checked="true"/>Pack</div><en-media type="image/png" hash="900150983cd24fb0d6963f7d28e17f72" />' +
    '<script>should not be imported</script></en-note>]]></content><created>20261216T141000Z</created><tag>Travel</tag>' +
    '<resource><data encoding="base64">YWJj</data><mime>image/png</mime>' +
    '<resource-attributes><file-name>Map (small).png</file-name></resource-attributes></resource></note>' +
    '<note><title>Travel &amp; work</title><content><![CDATA[<en-note>Second</en-note>]]></content></note></en-export>';
  const [asset, note, duplicate] = parseExport('Travel.enex', strToU8(exportXml));
  assert.equal(asset.path, 'Attachments/Travel & work/Map (small).png');
  assert.deepEqual(asset.bytes, strToU8('abc'));
  assert.match(note.markdown, /"created": "2026-12-16T14:10:00Z"/u);
  assert.match(note.markdown, /"tags": \["Travel"\]/u);
  assert.match(note.markdown, /\*\*Train\*\*/u);
  assert.match(note.markdown, /- \[x\] Pack/u);
  assert.match(note.markdown, /!\[Map \(small\)\.png\]\(<Attachments\/Travel%20%26%20work\/Map%20%28small%29\.png>\)/u);
  assert.doesNotMatch(note.markdown, /should not be imported/u);
  assert.equal(duplicate.path, 'Travel & work (2).md');
});

test('Keep ZIPs resolve exported attachments and preserve lists, labels, and dates', () => {
  const bytes = zipSync({
    'Takeout/Keep/Shopping.json': keepJson({
      title: 'Shopping', textContent: 'Later', labels: [{ name: 'Home' }], createdTimestampUsec: 1735689600000000,
      listContent: [{ isChecked: true, text: 'Coffee' }, { isChecked: false, text: 'Bread' }],
      attachments: [{ filePath: 'photos/Café.png' }, { filePath: '../missing.png' }],
    }),
    'Takeout/Keep/photos/Café.png': Uint8Array.of(3, 6, 9),
    'Takeout/Keep/Shopping.html': strToU8('<h1>Duplicate</h1>'),
  });
  const [image, note] = parseExport('Keep.zip', bytes);
  assert.equal(image.path, 'Attachments/Café.png');
  assert.equal(note.path, 'Shopping.md');
  assert.match(note.markdown, /"created": "2025-01-01T00:00:00\.000Z"/u);
  assert.match(note.markdown, /"tags": \["Home"\]/u);
  assert.match(note.markdown, /- \[x\] Coffee\n- \[ \] Bread/u);
  assert.match(note.markdown, /Attachments\/Caf%C3%A9\.png/u);
  assert.match(note.markdown, /Missing attachment: missing\.png/u);
});

test('Markdown archives preserve hierarchy and rewrite relative links after path normalization', () => {
  const bytes = zipSync({
    'Notebook/Home.md': strToU8('[Other](Sub/Other.markdown#topic)\n![Map](<Sub/a?.png>)\n' +
      '~~~md\n[example](Sub/Other.markdown)\n~~~\n'),
    'Notebook/Sub/Other.markdown': strToU8('# Other\n\n[Home](../Home.md)\n'),
    'Notebook/Sub/a?.png': Uint8Array.of(1),
  });
  const [asset, home, other] = parseExport('Notes.zip', bytes);
  assert.equal(asset.path, 'Notebook/Sub/a-.png');
  assert.equal(home.path, 'Notebook/Home.md');
  assert.match(home.markdown, /\(<Sub\/Other\.md#topic>\)/u);
  assert.match(home.markdown, /\(<Sub\/a-\.png>\)/u);
  assert.match(home.markdown, /\[example\]\(Sub\/Other\.markdown\)/u);
  assert.match(other.markdown, /\(<\.\.\/Home\.md>\)/u);
  assert.throws(() => parseExport('bad.zip', zipSync({ '../escape.md': strToU8('no') })), /invalid path/u);
  assert.throws(() => parseExport('large.zip', zipSync({ 'large.md': new Uint8Array(4 * 1024 * 1024) })), /3 MiB/u);
});

test('CSV rows preserve quoted multiline cells and use portable unique paths', () => {
  const rows = parseExport('Expenses.csv', strToU8('Name,Amount,Comments\r\nCON,1,"A, B\r\nC"\r\nCON,2,"Say ""hi"""\r\n'));
  assert.deepEqual(rows.map(({ path }) => path), ['_CON.md', '_CON (2).md']);
  assert.match(rows[0].markdown, /"Comments": "A, B\\nC"/u);
  assert.match(rows[1].markdown, /"Comments": "Say \\"hi\\""/u);
  assert.throws(() => parseExport('Rows.csv', strToU8('A,A\nB,C')), /unique headers/u);
});

test('a TextPack uses the export name and keeps relative media links', () => {
  const bundle = zipSync({
    'info.json': strToU8('{"type":"net.daringfireball.markdown"}'),
    'text.markdown': strToU8('![Diagram](assets/diagram.png)'),
    'assets/diagram.png': Uint8Array.of(3, 5),
  });
  const [asset, note] = parseExport('Trip notes.textpack', bundle);
  assert.equal(asset.path, 'assets/diagram.png');
  assert.equal(note.path, 'Trip notes.md');
  assert.equal(note.markdown, '![Diagram](<assets/diagram.png>)');
});

function mockProject(source, files) {
  const entries = new Map(files);
  let pending;
  const context = {
    files: {
      async stat(path) { return entries.get(path) ?? null; },
      async list(folder, offset, limit) {
        return [...entries.values()].filter(({ path }) => path.slice(0, path.lastIndexOf('/')) === folder).slice(offset, offset + limit);
      },
    },
    notes: {
      async read(path) { return entries.get(path).markdown; },
      async create(path, markdown) {
        assert.ok(!entries.has(path));
        entries.set(path, { path, kind: 'note', markdown });
      },
    },
    folders: {
      async create(path) {
        assert.ok(!entries.has(path));
        entries.set(path, { path, kind: 'folder' });
      },
    },
    attachments: {
      async readChunk(path, offset, length, version) {
        const asset = entries.get(path);
        assert.ok(!version || version === asset.version);
        const nextOffset = offset + length < asset.bytes.length ? offset + length : null;
        return {
          data: Buffer.from(asset.bytes.subarray(offset, nextOffset ?? asset.bytes.length)).toString('base64'),
          version: asset.version, size: asset.bytes.length, nextOffset,
        };
      },
    },
    transfers: {
      async begin(path) { assert.ok(!entries.has(path)); pending = { path, bytes: [] }; return 'transfer'; },
      async write(id, offset, data) {
        assert.equal(id, 'transfer');
        assert.equal(offset, pending.bytes.length);
        pending.bytes.push(...Buffer.from(data, 'base64'));
        return pending.bytes.length;
      },
      async finish() {
        const { path, bytes } = pending;
        entries.set(path, { path, bytes: Uint8Array.from(bytes), kind: 'attachment', version: 'written' });
        pending = undefined;
      },
      async cancel() { pending = undefined; },
    },
  };
  return { context, entries, values: { source, destination: 'Imported' } };
}

test('preview is read-only, import resumes in batches, and conflicts preserve previous files', async () => {
  const path = 'Export.zip', bytes = zipSync({
    'A.md': strToU8('[Diagram](diagram.png)'),
    'B.md': strToU8('Body B'), 'C.md': strToU8('Body C'), 'D.md': strToU8('Body D'), 'E.md': strToU8('Body E'),
    'diagram.png': Uint8Array.of(2, 4, 6),
  });
  const { context, entries, values } = mockProject(path, [[path, { path, kind: 'attachment', bytes, version: 'export-1' }]]);
  const run = (action, state) => importPanel({ ...context, action, values, state });
  const preview = await run('preview');
  assert.equal(JSON.parse(preview.state).total, 6);
  assert.equal(entries.size, 1);
  const assets = await run('import', preview.state);
  assert.deepEqual(entries.get('Imported/diagram.png').bytes, Uint8Array.of(2, 4, 6));
  const notes = await run('import', assets.state);
  assert.equal(JSON.parse(notes.state).position, 5);
  entries.set('Imported/E.md', { kind: 'note', markdown: 'Existing file' });
  const blocked = await run('import', notes.state);
  assert.match(blocked.blocks[2].text, /already uses Imported\/E\.md/u);
  assert.equal(entries.get('Imported/E.md').markdown, 'Existing file');
  assert.equal(JSON.parse(blocked.state).position, 5);
  entries.delete('Imported/E.md');
  const done = await run('import', blocked.state);
  assert.match(done.blocks[2].text, /Import complete/u);
  const previewAgain = await run('preview');
  const sameAsset = await run('import', previewAgain.state);
  assert.equal(JSON.parse(sameAsset.state).skipped, 1);
  const changed = await importPanel({ ...context, action: 'import', values: { ...values, destination: 'New' }, state: sameAsset.state });
  assert.match(changed.blocks[2].text, /Preview again/u);
});

test('an extracted folder imports one item at a time and resolves local Keep attachments', async () => {
  const files = [
    { path: 'Exports', kind: 'folder' },
    { path: 'Exports/pics.png', kind: 'attachment', bytes: Uint8Array.of(9), version: '1' },
    { path: 'Exports/Food.json', kind: 'attachment', bytes: keepJson({ title: 'Meal', attachments: [{ filePath: 'pics.png' }] }), version: '2' },
    { path: 'Exports/Guide.md', kind: 'note', markdown: 'Plain text' },
  ];
  const { context, entries, values } = mockProject('Exports', files.map((entry) => [entry.path, entry]));
  let result = await importPanel({ ...context, action: 'preview', values });
  assert.equal(JSON.parse(result.state).total, 3);
  while (JSON.parse(result.state).position < 3) {
    const next = await importPanel({ ...context, action: 'import', values, state: result.state });
    assert.notEqual(next.state, result.state, next.blocks[2].text);
    result = next;
  }
  assert.match(entries.get('Imported/Food.md').markdown, /!\[pics\.png\]\(<pics\.png>\)/u);
  assert.equal(entries.get('Imported/Guide.md').markdown, 'Plain text');
});

test('the packaged script runs without browser and Node globals', async () => {
  const { asset } = JSON.parse(await readFile(new URL('./dist/catalog-entry.json', import.meta.url), 'utf8'));
  const packageFile = new URL('./dist/' + asset, import.meta.url);
  const { code, manifest } = JSON.parse(await readFile(packageFile, 'utf8'));
  const sandbox = {};
  runInNewContext(code, sandbox);
  const path = 'Exports/Notes.html';
  const bytes = strToU8('<h1>Café</h1><p>Tea &amp; coffee 🍵</p>');
  let opened;
  await sandbox.LodePlugin.default.commands.import({
    workspace: {
      getContext: async () => ({ menu: 'attachment', targetPath: path }),
      openModal: async (panel, state) => { opened = { panel, state }; },
    },
  });
  assert.equal(opened.panel, 'import');
  const { context, values } = mockProject(path, [[path, { path, kind: 'attachment', bytes, version: '1' }]]);
  const result = await sandbox.LodePlugin.default.panels.import({ ...context, state: opened.state, action: 'preview', values });
  assert.equal(manifest.apiVersion, 15);
  assert.equal(manifest.id, 'lode-tools.import-inbox');
  assert.ok(manifest.commands.some(({ id }) => id === 'import'));
  assert.ok(manifest.panels.some(({ id }) => id === opened.panel));
  assert.match(result.blocks[4].text, /# Café[\s\S]*Tea & coffee 🍵/u);
});
