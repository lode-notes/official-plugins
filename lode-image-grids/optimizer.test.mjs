import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { t } from './src/translate.js';

const source = await readFile(new URL('./optimizer.js', import.meta.url), 'utf8');
function load(document) {
  return runInNewContext(source.replace('return { activate };', 'return { activate, checkSource, encode, validSize };')
    + '\nImageOptimizer;', { document, t });
}

test('offers the action only for supported attachment paths', async () => {
  const menus = new Map();
  const dialogs = [];
  const api = {
    menus: { register: (_id, surface, items) => {
      menus.set(surface, items);
      return () => menus.delete(surface);
    } },
    dialogs: { open: (options) => dialogs.push(options) },
  };
  assert.equal(load().activate(api), undefined);
  const dispose = load().activate({ ...api, projectFiles: {} });
  for (const items of menus.values()) {
    assert.equal(items({ kind: 'attachment', path: 'photos/picture.SVG' }).length, 0);
    assert.equal(items({ kind: 'folder', path: 'folder.jpg' }).length, 0);
    const [action] = items({ kind: 'attachment', path: 'photos/picture.JPEG' });
    assert.equal(action.label, 'Edit image…');
    await action.run();
  }
  assert.equal(dialogs.length, 2);
  assert.ok(dialogs.every(({ title }) => title === 'Edit image'));
  dispose();
  assert.equal(menus.size, 0);
});

test('rejects renamed images and animated PNG or WebP', () => {
  const { checkSource } = load();
  const bytes = (hex) => Buffer.from(hex.replaceAll(' ', ''), 'hex');
  assert.doesNotThrow(() => checkSource(bytes('ffd8ff'), 'image/jpeg'));
  assert.throws(() => checkSource(bytes('ffd8ff'), 'image/png'), /do not match/u);
  assert.throws(() => checkSource(bytes('89504e470d0a1a0a 00000008 6163544c'), 'image/png'), /Animated/u);
  assert.throws(() => checkSource(bytes('52494646 20000000 57454250 56503858 0a000000 02'), 'image/webp'), /Animated/u);
});

test('bounds canvas size and rejects silent PNG fallback', async () => {
  const calls = [];
  const canvas = {
    getContext: () => ({
      fillRect: (...args) => calls.push(['fill', ...args]),
      drawImage: () => calls.push(['draw']),
    }),
    toBlob: (resolve, format, quality) => {
      calls.push([format, quality]);
      resolve(new Blob([], { type: 'image/png' }));
    },
  };
  const { encode, validSize } = load({ createElement: () => canvas });
  assert.equal(validSize(8192, 3000), true);
  for (const [width, height] of [[0, 1], [10.5, 10], [8193, 1], [8192, 8192]]) {
    assert.equal(validSize(width, height), false);
  }
  await assert.rejects(encode({}, 2, 1, 'image/jpeg', 0.75), /cannot encode/u);
  assert.deepEqual(calls, [['fill', 0, 0, 2, 1], ['draw'], ['image/jpeg', 0.75]]);
  assert.deepEqual([canvas.width, canvas.height], [0, 0]);
});
