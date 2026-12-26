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

test('registers a desktop file viewer and uses only scoped attachment reads', async () => {
  const bytes = await fixture();
  let viewer;
  const api = {
    platform: 'desktop', project: '/test', addStyle() {},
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
    api.projectFiles.read = async () => { throw new Error('Attachment access denied'); };
    await assert.rejects(viewer.options.searchText('Guide.epub', signal), /access denied/);
  } finally { dom.window.close(); }
});
