import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('', { runScripts: 'outside-only' });
const { window } = dom;
for (const name of [
  'AbortController', 'AbortSignal', 'CompressionStream', 'DecompressionStream',
  'ReadableStream', 'TextDecoder', 'TextEncoder', 'TransformStream', 'WritableStream',
]) window[name] = globalThis[name];
const { document, Uint8Array } = window;
const compiled = await build({
  entryPoints: ['src/plugin.ts'], bundle: true, write: false, format: 'iife',
  loader: { '.css': 'text' }, globalName: 'LodeWebviewPlugin',
});
const { activate } = window.eval(`${compiled.outputFiles[0].text}\nLodeWebviewPlugin;`);
const encode = (text) => Uint8Array.from(Buffer.from(text, 'latin1'));

function mount(bytes, { size = bytes.length, read, stat, settings = {}, signal = new AbortController().signal } = {}) {
  const file = { path: 'Reports/Report.RTF', size, stamp: 'stamp' };
  const root = document.createElement('div');
  activate({
    platform: 'desktop',
    settings,
    addStyle(css) { assert.match(css, /lode-document-preview-paper/); },
    projectFiles: {
      stat: stat ?? (async (path) => {
        assert.equal(path, file.path);
        return file;
      }),
      read: async (entry, limit, readSignal) => {
        assert.equal(entry, file);
        assert.equal(limit, 4 * 1024 * 1024);
        assert.equal(readSignal, signal);
        return read ? read() : bytes;
      },
    },
    workspace: {
      registerFileViewer(extension, render) {
        assert.equal(extension, 'rtf');
        render(root, { path: file.path, signal });
      },
    },
  });
  return root;
}

test('opens RTF bytes with rich formatting, Unicode, literal markup, and an embedded PNG', async () => {
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAADUlEQVR4AQECAP3/AAAAAgABfgUN0gAAAABJRU5ErkJggg==', 'base64');
  const content = String.raw`{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0 Georgia;}}{\colortbl;\red176\green32\blue48;}
\pard\qc\f0\fs36\b\cf1 Heading\b0\cf0\par
\pard\ql\fs24 \i Caf\'e9\i0  \u8212? <script>\par
{\field{\*\fldinst HYPERLINK "https://example.invalid/"}{\fldrslt Example link}}\par
{\pict\pngblip\picw1\pich1 ${pixel.toString('hex')}}}`;
  const root = mount(encode(`\xef\xbb\xbf${content}`), {
    settings: { 'preview-zoom': '150%', 'page-width': 'Fill pane' },
  });
  assert.match(root.textContent, /Opening rich text/);
  await setTimeout(0);
  assert.equal(root.querySelector('h2').textContent, 'Report.RTF');
  const page = root.querySelector('article');
  assert.ok(page, root.textContent);
  const preview = root.querySelector('.lode-document-preview-wide');
  assert.equal(preview?.style.getPropertyValue('--lode-document-preview-zoom'), '150%');
  assert.match(page.textContent, /Café — <script>/);
  assert.match(page.textContent, /Example link/);
  const heading = [...page.querySelectorAll('span')].find((span) => span.textContent === 'Heading');
  assert.equal(heading.style.fontWeight, 'bold');
  assert.equal(heading.style.fontSize, '18pt');
  assert.equal(heading.style.color, 'rgb(176, 32, 48)');
  assert.equal(heading.parentElement.style.textAlign, 'center');
  assert.equal(page.querySelector('a, script, iframe, [contenteditable]'), null);
  assert.equal(page.querySelector('img').src, `data:image/png;base64,${pixel.toString('base64')}`);
});

test('handles malformed, empty, oversized, and denied files', async () => {
  const malformed = mount(encode('not RTF'));
  const empty = mount(encode(String.raw`{\rtf1\ansi }`));
  let reads = 0;
  const oversized = mount(encode(''), { size: 4 * 1024 * 1024 + 1, read() { reads++; } });
  const denied = mount(encode(''), { stat: async () => { throw new Error('Permission denied'); }, read() { reads++; } });
  await setTimeout(0);
  assert.match(malformed.textContent, /Could not preview this RTF/);
  assert.match(empty.textContent, /no content/);
  assert.match(oversized.textContent, /4 MiB preview limit/);
  assert.match(denied.textContent, /attachment read access/);
  assert.equal(reads, 0);
});

test('ignores pending reads after the viewer is closed', async () => {
  const controller = new AbortController();
  let finish;
  const root = mount(encode(''), {
    signal: controller.signal,
    read: () => new Promise((resolve) => { finish = resolve; }),
  });
  await setTimeout(0);
  controller.abort();
  root.replaceChildren();
  finish(encode(String.raw`{\rtf1\ansi Late document}`));
  await setTimeout(0);
  assert.equal(root.childElementCount, 0);
});

test('requires a desktop project file API', () => {
  for (const context of [{ platform: 'mobile', projectFiles: {} }, { platform: 'desktop' }]) {
    activate({ ...context, addStyle: () => assert.fail('unexpected activation') });
  }
});

const ns = 'http://schemas.openxmlformats.org';
const rel = `${ns}/officeDocument/2006/relationships`;
const packageRels = (...entries) => `<Relationships xmlns="${ns}/package/2006/relationships">${
  entries.map(([id, type, target]) => `<Relationship Id="${id}" Type="${rel}/${type}" Target="${target}"/>`).join('')
}</Relationships>`;
const wordNs = `${ns}/wordprocessingml/2006/main`;
const wordXml = `<w:document xmlns:w="${wordNs}"><w:body>
  <w:p/><w:p><w:r><w:t>Café </w:t></w:r><w:r><w:t>&lt;b&gt;plan&lt;/b&gt;</w:t></w:r></w:p>
  <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Table text</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
</w:body></w:document>`;
const fixtures = {
  docx: {
    '_rels/.rels': packageRels(['r1', 'officeDocument', 'word/main.xml']),
    'word/main.xml': wordXml,
  },
  xlsx: {
    'xl/workbook.xml': `<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${rel}">
      <sheets><sheet name="Budget &amp; Costs" sheetId="1" r:id="r9"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': packageRels(['r9', 'worksheet', '/xl/worksheets/summary.xml'], ['r3', 'sharedStrings', 'sharedStrings.xml']),
    'xl/sharedStrings.xml': `<sst xmlns="${ns}/spreadsheetml/2006/main"><si><r><t>Office </t></r><r><t>chairs</t></r></si></sst>`,
    'xl/worksheets/summary.xml': `<worksheet xmlns="${ns}/spreadsheetml/2006/main"><sheetData><row r="7">
      <c r="D7" t="s"><v>0</v></c><c t="inlineStr"><is><t>Paper</t></is></c><c r="F7"><f>20+22</f><v>42</v></c>
    </row></sheetData></worksheet>`,
  },
  pptx: {
    'ppt/presentation.xml': `<p:presentation xmlns:p="${ns}/presentationml/2006/main" xmlns:r="${rel}">
      <p:sldIdLst><p:sldId id="300" r:id="r2"/><p:sldId id="256" r:id="r1"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': packageRels(['r1', 'slide', 'slides/slide1.xml'], ['r2', 'slide', 'slides/slide2.xml']),
    ...Object.fromEntries(['Second', 'First'].map((text, index) => [`ppt/slides/slide${index + 1}.xml`,
      `<p:sld xmlns:p="${ns}/presentationml/2006/main" xmlns:a="${ns}/drawingml/2006/main"><p:cSld><p:spTree>
        <p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r><a:br/><a:r><a:t>slide</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld></p:sld>`])),
  },
};

async function packageFile(parts) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [name, text] of Object.entries(parts)) await zip.add(name, new TextReader(text));
  return Uint8Array.from(await zip.close());
}

function officeApi(bytes, { settings = {}, stat, read } = {}) {
  const providers = new Map();
  let changeSettings;
  activate({
    platform: 'desktop',
    settings,
    addStyle() {},
    onSettingsChange(callback) { changeSettings = callback; },
    projectFiles: {
      stat: stat ?? (async (path) => ({ path, size: bytes.length, stamp: '1' })),
      read: read ?? (async () => bytes),
    },
    workspace: {
      registerFileViewer(extension) { assert.equal(extension, 'rtf'); },
      registerAttachmentSearch(extension, mount, extract) {
        providers.set(extension, { mount, extract });
        return () => providers.delete(extension);
      },
    },
  });
  return { providers, changeSettings };
}

test('Office search extracts paragraphs, cells, and slides in document order and highlights exact offsets', async () => {
  const samples = [
    ['docx', [['Paragraph 2', 'Café <b>plan</b>'], ['Paragraph 3', 'Table text']]],
    ['xlsx', [['Budget & Costs!D7', 'Office chairs'], ['Budget & Costs!E7', 'Paper'], ['Budget & Costs!F7', '42']]],
    ['pptx', [['Slide 1', 'First\nslide'], ['Slide 2', 'Second\nslide']]],
  ];
  for (const [format, expected] of samples) {
    const { providers } = officeApi(await packageFile(fixtures[format]), { settings: { 'office-match-context': 'Match only' } });
    const { extract, mount } = providers.get(format);
    const signal = new AbortController().signal;
    const path = `Attachments/Office.${format}`;
    const blocks = await extract(path, signal);
    assert.deepEqual(Array.from(blocks, ({ label, text }) => [label, text]), expected);
    const destination = { locator: blocks[0].locator, from: 1, to: 4 };
    const root = document.createElement('div');
    mount(root, { path, signal, destination });
    await waitFor(() => root.querySelector('mark'));
    assert.equal(root.querySelector('h3').textContent, expected[0][0]);
    assert.equal(root.querySelector('mark').textContent, expected[0][1].slice(1, 4));
    assert.equal(root.querySelectorAll('h3').length, 1);
    assert.equal(root.querySelector('b'), null);
  }
});

async function waitFor(predicate) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await setTimeout(10);
  }
  assert.fail('Office match preview did not render');
}

test('Office formats can be toggled without affecting RTF', () => {
  const settings = { 'index-xlsx': false };
  const { providers, changeSettings } = officeApi(encode(''), { settings });
  assert.deepEqual([...providers.keys()], ['docx', 'pptx']);
  changeSettings({ 'index-xlsx': true, 'index-pptx': false });
  assert.deepEqual([...providers.keys()], ['docx', 'xlsx']);
});

test('Office search handles bad files, denied reads, XML limits, and cancellation', async () => {
  const signal = new AbortController().signal;
  const path = 'Test.docx';
  for (const bytes of [
    encode('Not a zip'),
    await packageFile({ 'word/document.xml': '<!DOCTYPE w:document>' + wordXml }),
    await packageFile({ 'word/document.xml': wordXml + ' '.repeat(8 * 1024 * 1024) }),
  ]) {
    const { providers } = officeApi(bytes);
    await assert.rejects(providers.get('docx').extract(path, signal));
  }
  const denied = officeApi(encode(''), { stat: async () => { throw new Error('Permission denied'); } });
  await assert.rejects(denied.providers.get('docx').extract(path, signal), /Permission denied/);
  const oversized = officeApi(encode(''), {
    stat: async () => ({ path, size: 32 * 1024 * 1024 + 1 }),
    read: () => assert.fail('oversized file read'),
  });
  await assert.rejects(oversized.providers.get('docx').extract(path, signal), /scan limit/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(oversized.providers.get('docx').extract(path, controller.signal), { name: 'AbortError' });
  assert.equal((await oversized.providers.get('docx').extract('~$Test.docx', signal)).length, 0);
});
