import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultSpeed, maxSpeed, minSpeed, pixelsPerSecond, readingEffort, readingSpeed } from './src/pace.js';

test('pace stays within a usable range and rejects incomplete values', () => {
  assert.equal(readingSpeed(NaN), defaultSpeed);
  assert.equal(readingSpeed(12), minSpeed);
  assert.equal(readingSpeed(900), maxSpeed);
  assert.equal(readingSpeed(135.7), 136);
});

test('rendered code and tables take longer than prose of the same height', () => {
  const text = 'One two three four five six seven eight nine ten.';
  const blocks = [
    { end: 100, height: 100, effort: readingEffort(text) },
    { end: 200, height: 100, effort: readingEffort(text, { codeLines: 6 }) },
    { end: 300, height: 100, effort: readingEffort(text, { tableCells: 12 }) },
  ];
  const [prose, code, table] = [10, 100, 200].map((position) => pixelsPerSecond(blocks, position, 160));
  assert.ok(prose > code && prose > table);
  assert.equal(pixelsPerSecond(blocks, 400, 160), table);
  assert.equal(pixelsPerSecond(blocks, 10, 320), prose * 2);
});

test('sparse blocks and dense text keep bounded speeds', () => {
  assert.ok(readingEffort('這一段文字沒有空格也能估計閱讀速度') > 8);
  assert.equal(pixelsPerSecond([{ end: 1000, height: 1000, effort: 8 }], 25, 60), 28);
  assert.equal(pixelsPerSecond([{ end: 100, height: 100, effort: 1000 }], 25, 60), 1.3);
  assert.equal(pixelsPerSecond([], 0, 60), 18);
});
