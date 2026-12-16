import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { coordinates, fitPins, mapPins } from './src/coordinates.js';

test('accepts literal and computed coordinates, including 0 and boundary values', () => {
  assert.deepEqual(coordinates('0, -180'), { lat: 0, lon: -180 });
  assert.deepEqual(coordinates([90, '180']), { lat: 90, lon: 180 });
  for (const invalid of [null, '0,', [false, 1], [1, 2, 3], [NaN, 0], [91, 0], [0, 181]]) assert.equal(coordinates(invalid), null);
});

test('projects available columns, pages through results, and counts invalid or omitted points', () => {
  const reads = [];
  const snapshot = {
    columns: [{ id: 'note.place' }, { id: 'note.hue' }],
    options: { coordinates: 'place', color: 'hue' },
    total: 505,
    readRows(offset, limit) {
      reads.push([offset, limit]);
      return Array.from({ length: limit }, (_, i) => {
        const index = offset + i;
        return { path: `places/site-${index}.md`, values: [index === 0 ? 'invalid' : '42, -70', '#4169e1'] };
      });
    },
  };
  const result = mapPins(snapshot, 502);
  assert.deepEqual(reads, [[0, 500], [500, 2]]);
  assert.equal(result.pins.length, 501);
  assert.equal(result.invalid, 1);
  assert.equal(result.omitted, 3);
  assert.equal(result.pins[0].title, 'site-1');
  assert.equal(result.pins[0].color, '#4169e1');
  assert.equal(mapPins({ ...snapshot, columns: [] }).missingColumn, true);
});

test('centers a compact view across the date line', () => {
  const fit = fitPins([{ lat: 6, lon: 178 }, { lat: 10, lon: -178 }], 850, 420);
  assert.equal(fit.lon, -180);
  assert.equal(fit.lat, 8);
  assert.ok(fit.zoom > 10);
  assert.deepEqual(fitPins([], 850, 420), { lon: 0, lat: 0, zoom: 1 });
});

test('the desktop webview bundle registers an API 15 view using only the trusted grant', async () => {
  const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.apiVersion, 15);
  assert.deepEqual(manifest.permissions, ['app:trusted']);
  const { outputFiles } = await build({
    entryPoints: ['src/map.js'], bundle: true, format: 'iife', globalName: 'LodeWebviewPlugin', write: false,
  });
  const webview = runInNewContext(outputFiles[0].text + '\nLodeWebviewPlugin');
  let registered;
  const dispose = () => {};
  const cleanup = webview.activate({ bases: { registerView(id, view) { registered = { id, ...view }; return dispose; } } });
  assert.equal(registered.id, 'map');
  assert.equal(registered.options[0].default, 'note.coordinates');
  assert.equal(typeof registered.mount, 'function');
  assert.equal(cleanup, dispose);
});
