import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activate, decode, editorText, importCopy, saveOriginal } from './webview.js';

const encode = (value) => new TextEncoder().encode(value);

test('loads UTF-8 text and rejects binary or oversized input', () => {
  assert.equal(decode(encode('\ufeffreadme\r\n')), '\ufeffreadme\r\n');
  assert.equal(editorText('\ufeffreadme\r\n'), 'readme\n');
  assert.throws(() => decode(new Uint8Array([0xff])));
  assert.throws(() => decode(new Uint8Array([0])), /UTF-8/);
  assert.throws(() => decode(new Uint8Array(2 * 1024 * 1024 + 1)), /2 MiB/);
});

test('saving preserves BOM and newlines and declines to overwrite an outside edit', async () => {
  const signal = new AbortController().signal;
  const before = '\ufefforiginal\r\n';
  let contents = before;
  const source = {
    read: async () => encode(contents),
    write: async (bytes) => { contents = decode(bytes); },
  };
  assert.equal(await saveOriginal(source, before, 'updated\n', signal), '\ufeffupdated\r\n');
  assert.equal(contents, '\ufeffupdated\r\n');
  await assert.rejects(saveOriginal(source, before, 'other draft', signal), /changed on disk/);
  assert.equal(contents, '\ufeffupdated\r\n');
});

test('imports saved bytes using the host collision handling', async () => {
  const project = {
    async importFile(folder, file) {
      assert.equal(folder, 'Inbox');
      assert.equal(file.name, 'README.md');
      assert.equal(decode(await file.arrayBuffer()), '\ufeff# README\r\n');
      return 'Inbox/README (2).md';
    },
  };
  assert.equal(await importCopy(project, ' Inbox ', 'README.markdown', '\ufeff# README\r\n'), 'Inbox/README (2).md');
  await assert.rejects(importCopy({ importFile() { throw Error('Permission denied'); } }, '', 'README.md', ''), /Permission denied/);
});

test('registers the viewer only on desktop and disposes its command and styles', () => {
  assert.equal(activate({ platform: 'mobile' }), undefined);
  const disposals = [];
  const stop = activate({
    platform: 'desktop',
    addStyle: () => () => disposals.push('style'),
    commands: { register(id, command) {
      assert.equal(id, 'open');
      assert.equal(command.title, 'Open loose file');
      return () => disposals.push('command');
    } },
  });
  stop();
  assert.deepEqual(disposals, ['command', 'style']);
});
