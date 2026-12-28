import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('', { runScripts: 'outside-only' });
const { window } = dom;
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
