import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInThisContext } from 'node:vm';

const source = await readFile(new URL('./image-recognition.js', import.meta.url), 'utf8');
const { includes, matches, options, regions } = runInThisContext(`(() => { ${source}\nreturn ImageRecognition; })()`);

test('finds a subject in a textless image without mixing terms from different regions', () => {
  const rows = [
    { path: 'IMG_1.jpg', regions: [
      { kind: 'photo', text: 'red bicycle, red bike', box: [100, 100, 700, 800] },
    ] },
    { path: 'IMG_2.jpg', regions: [
      { kind: 'photo', text: 'blue bike' }, { kind: 'photo', text: 'red car' },
    ] },
  ];
  assert.deepEqual(matches(rows, 'find a photo of a red bike').map(({ row }) => row.path), ['IMG_1.jpg']);
  assert.equal(matches(rows, 'IMG_1').length, 0);
});

test('indexes handwritten lines without accepting invalid highlight coordinates', () => {
  const mode = options({ 'image-search-photos': false, 'image-search-language': 'French' });
  const result = regions(JSON.stringify({
    photos: [{ text: 'yellow helmet' }],
    handwriting: [
      { text: 'Déjeuner à midi', box: [10, 40, 520, 80] },
      { text: 'réunion', box: [120, 0, 1001, 20] },
    ],
  }), mode);
  const rows = [{ path: 'scan.png', regions: result }];
  assert.deepEqual(matches(rows, 'à MIDI')[0].region.box, [10, 40, 520, 80]);
  assert.equal(matches(rows, 'réunion')[0].region.box, null);
  assert.equal(matches(rows, 'yellow helmet').length, 0);
  assert.throws(() => regions('{}', mode), /invalid-response/);
});

test('search folder prefixes stay within the chosen project folders', () => {
  const mode = options({ 'image-search-include': ' photos\\trips/ ', 'image-search-exclude': 'photos/trips/private' });
  assert.equal(includes('photos/trips/weekend/DSC.JPG', mode), true);
  assert.equal(includes('photos/trips/private/DSC.JPG', mode), false);
  assert.equal(includes('photos/trips2/DSC.JPG', mode), false);
  assert.equal(includes('photos/trips/diagram.svg', mode), false);
});
