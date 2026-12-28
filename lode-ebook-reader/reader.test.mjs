import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/index-native.js';
import { build } from 'esbuild';

const dom = new JSDOM('', { url: 'https://lode.test' });
dom.window.Range.prototype.getBoundingClientRect = () => ({ top: 0 });
for (const name of ['DOMParser', 'Node', 'NodeFilter', 'window', 'document', 'localStorage', 'CSS', 'EventTarget', 'HTMLDetailsElement']) {
  globalThis[name] = dom.window[name] ?? {};
}
const compiled = await build({ stdin: { contents: `
  export * from './src/book.ts';
  export * from './src/chapter.ts';
  export * from './src/plugin.ts';
`, resolveDir: process.cwd() }, bundle: true, format: 'esm', write: false });
const { activate, readBook, contents, chapter, resolveCfi, displayRange, matchRange, searchText } =
  await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].contents).toString('base64')}`);

const xhtml = (content) => `<html xmlns="http://www.w3.org/1999/xhtml"><body>${content}</body></html>`;
async function fixture(extra = {}) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, level: 0 });
  const files = {
    'META-INF/container.xml': `<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>
      <rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    'OPS/book.opf': `<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="id" version="3.0">
      <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">fixture</dc:identifier>
      <dc:title>Fixture</dc:title></metadata><manifest>
      <item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>
      <item id="one" href="one.xhtml" media-type="application/xhtml+xml"/>
      <item id="two" href="two.xhtml" media-type="application/xhtml+xml"/></manifest>
      <spine><itemref idref="one"/><itemref idref="two"/></spine></package>`,
    'OPS/nav.xhtml': xhtml(`<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol>
      <li><a href="one.xhtml">First chapter</a><ol><li><a href="two.xhtml#topic">Second chapter</a></li></ol></li></ol></nav>`),
    'OPS/one.xhtml': xhtml('<p>Start here.</p>'),
    'OPS/two.xhtml': xhtml(`<h1 id="topic">Second chapter</h1>
      <p>A <em>searchable</em> passage.</p><p>A searchable passage.</p>
      <script>DO_NOT_INDEX</script><iframe src="https://outside.invalid/"/><svg/>
      <p style="background:url(https://outside.invalid)" onclick="alert(1)"><a href="https://outside.invalid">External</a>
      <a href="one.xhtml">Back</a><img src="https://outside.invalid/a.jpg" alt="Remote"/></p>`),
    ...extra,
  };
  for (const [path, text] of Object.entries(files)) await zip.add(path, new TextReader(text));
  return zip.close();
}

test('uses the same passages for EPUB search, exact highlights and CFI links', async () => {
  const signal = new AbortController().signal;
  const book = await readBook(await fixture(), signal);
  try {
    assert.deepEqual(contents(book).map(({ label, depth }) => [label, depth]), [['First chapter', 0], ['Second chapter', 1]]);
    const indexed = await searchText(book, signal);
    assert.equal(indexed.some(({ text }) => text.includes('DO_NOT_INDEX')), false);
    const [first, second] = indexed.filter(({ text }) => text === 'A searchable passage.');
    assert.notEqual(first.locator, second.locator);
    const resolved = resolveCfi(book, first.locator);
    assert.equal(resolved.index, 1);
    const rendered = await chapter(book, resolved.index, true);
    const root = document.createElement('div');
    root.append(rendered.content);
    const target = rendered.passages.find(({ locator }) => locator === first.locator);
    assert.equal(matchRange(target, 2, 20)?.toString(), 'searchable passage');
    assert.equal(displayRange(resolved.anchor(rendered.doc), rendered.textNodes)?.startContainer.data, 'A ');
    assert.equal(root.querySelector('script, iframe, svg, img, [style], [onclick], [href^="http"]'), null);
    assert.equal(root.querySelector('[data-book-path]').dataset.bookPath, 'OPS/one.xhtml');
  } finally { await book.close(); }
});

test('rejects protected resources and canceled reads', async () => {
  const bytes = await fixture({ 'META-INF/encryption.xml': `<encryption xmlns:e="http://www.w3.org/2001/04/xmlenc#">
    <e:EncryptedData><e:EncryptionMethod Algorithm="urn:unsupported"/></e:EncryptedData></encryption>` });
  await assert.rejects(readBook(bytes, new AbortController().signal), /DRM-free/);
  await assert.rejects(readBook(bytes, AbortSignal.abort()), { name: 'AbortError' });
});

test('connects a Calibre folder, filters its catalog, and reopens the same project copy', async () => {
  const bytes = await fixture();
  const root = document.createElement('div');
  const mount = { id: 'test-library', name: 'Calibre books', access: 'read' };
  const uuid = '476eedc5-987f-4553-8d15-10545e80385c';
  const bookPath = 'Books/Calibre/Fixture.epub';
  const opened = [];
  let view;
  let command;
  let imports = 0;
  const api = {
    platform: 'desktop', project: '/calibre-test', addStyle() {},
    calibreLibrary: {
      canImport: true,
      async books(id) {
        assert.equal(id, mount.id);
        return { truncated: false, books: [
          { id: 1, uuid, title: 'Fixture', authors: 'Émilie', series: 'Science', tags: 'Physics', hasEpub: true },
          { id: 2, uuid: null, title: 'A PDF', authors: 'Another author', series: null, tags: '', hasEpub: false },
        ] };
      },
      async epub(id, book, expectedUuid) {
        assert.deepEqual([id, book, expectedUuid], [mount.id, 1, uuid]);
        return bytes;
      },
    },
    files: { mounts: {
      async request(mode) { assert.equal(mode, 'read'); return mount; },
      async list() { return [mount]; },
    } },
    projectFiles: {
      async stat(path) { assert.equal(path, bookPath); assert.equal(imports, 1); },
      async ensureFolder(folder) { assert.equal(folder, 'Books/Calibre'); return folder; },
      async importFile(folder, file) {
        assert.equal(`${folder}/${file.name}`, bookPath);
        assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes);
        imports++;
        return bookPath;
      },
    },
    commands: { register(id, entry) { assert.equal(id, 'calibre-library'); command = entry; } },
    workspace: {
      registerView(id, _title, mountView) { assert.equal(id, 'calibre-library'); view = mountView; },
      registerFileViewer() {},
      async openView(id) { assert.equal(id, 'calibre-library'); view(root, { signal: new AbortController().signal }); return true; },
      async openFile(path) { opened.push(path); return true; },
    },
  };
  activate(api);
  const button = (label) => [...root.querySelectorAll('button')].find(({ textContent }) => textContent === label);
  async function ready(label) {
    for (let i = 0; i < 125 && (!button(label) || button(label).disabled); i++) await setTimeout(8);
    assert.equal(button(label)?.disabled, false, root.querySelector('[role=status]')?.textContent);
  }
  await command.run();
  button('Connect Calibre library').click();
  await ready('Import and read');
  assert.equal(button('No EPUB').disabled, true);
  const filter = root.querySelector('input');
  filter.value = 'émi physics';
  filter.dispatchEvent(new window.Event('input'));
  assert.equal(root.querySelectorAll('li').length, 1);
  button('Import and read').click();
  await ready('Import and read');
  assert.deepEqual(opened, [bookPath]);
  await command.run();
  await ready('Import and read');
  button('Import and read').click();
  await ready('Import and read');
  assert.deepEqual(opened, [bookPath, bookPath]);
  assert.equal(imports, 1);
});

test('registers a desktop file viewer and uses only scoped attachment reads', async () => {
  const bytes = await fixture();
  let viewer;
  const api = {
    platform: 'desktop', project: '/test', addStyle() {},
    settings: {},
    projectFiles: {
      async stat(path) { assert.equal(path, 'Guide.epub'); return { path, size: bytes.length, stamp: 'fixture' }; },
      async read(file, limit, signal) { assert.equal(file.path, 'Guide.epub'); assert.ok(limit >= bytes.length); assert.ok(signal); return bytes; },
    },
    workspace: { registerFileViewer(extension, mount, options) { assert.equal(extension, 'epub'); viewer = { mount, options }; } },
  };
  activate({ ...api, platform: 'mobile' });
  assert.equal(viewer, undefined);
  activate(api);
  const signal = new AbortController().signal;
  try {
    const results = await viewer.options.searchText('Guide.epub', signal);
    assert.equal(results.find(({ text }) => text === 'Start here.').label, 'First chapter');
    const root = document.createElement('div');
    document.body.append(root);
    async function waitFor(text) {
      for (let i = 0; i < 125 && root.querySelector('[role=status]')?.textContent !== text; i++) await setTimeout(8);
      assert.equal(root.querySelector('[role=status]')?.textContent, text);
    }
    const close = viewer.mount(root, { path: 'Guide.epub', signal });
    await waitFor('Chapter 1 of 2');
    [...root.querySelectorAll('button')].find(({ textContent }) => textContent === 'Next chapter').click();
    await waitFor('Chapter 2 of 2');
    close();
    const closeAgain = viewer.mount(root, { path: 'Guide.epub', signal });
    await waitFor('Chapter 2 of 2');
    closeAgain();
    api.settings = { 'remember-position': false, 'show-contents': true, 'text-size': '130%' };
    const closeWithoutPosition = viewer.mount(root, { path: 'Guide.epub', signal });
    await waitFor('Chapter 1 of 2');
    assert.equal(root.querySelector('nav').hidden, false);
    assert.equal(root.querySelector('article').style.fontSize, '130%');
    closeWithoutPosition();
    const passage = results.find(({ text }) => text === 'A searchable passage.');
    const closePassage = viewer.mount(root, { path: 'Guide.epub', signal, destination: { locator: passage.locator } });
    await waitFor('Chapter 2 of 2');
    closePassage();
    api.settings = {};
    const closeWithPosition = viewer.mount(root, { path: 'Guide.epub', signal });
    await waitFor('Chapter 2 of 2');
    closeWithPosition();
    api.projectFiles.read = async () => { throw new Error('Attachment access denied'); };
    await assert.rejects(viewer.options.searchText('Guide.epub', signal), /access denied/);
  } finally { dom.window.close(); }
});
