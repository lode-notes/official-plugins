import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildJapaneseReadings } from './src/japanese-dictionary.mjs';
import { pronunciationTarget, readingEdits, suggestReadings } from './src/pronunciation.js';
import { arabicReadings, arabicTarget } from './src/arabic.js';

test('pronunciation prompts target nearby Han text, including Japanese with kana', () => {
  assert.deepEqual(pronunciationTarget('Try 日本語です。', 10), { from: 4, to: 9, text: '日本語です', hasKana: true });
  assert.deepEqual(pronunciationTarget('你好！', 3), { from: 0, to: 2, text: '你好', hasKana: false });
  assert.equal(pronunciationTarget('English only', 12), undefined);
  assert.equal(pronunciationTarget('ひらがな', 4), undefined);
  assert.equal(pronunciationTarget('日本 then English', 17), undefined);
});

test('Japanese uses dictionary readings and keeps matching kana outside the annotation', async () => {
  const readings = await buildJapaneseReadings((path, encoding) => readFile(new URL(path, import.meta.url), encoding));
  assert.deepEqual(suggestReadings('漢字', 'Japanese', readings), [{ from: 0, text: '漢字', reading: 'かんじ' }]);
  assert.deepEqual(suggestReadings('食べる', 'Japanese', readings), [{ from: 0, text: '食', reading: 'た' }]);
  assert.deepEqual(suggestReadings('食べました', 'Japanese', readings), [{ from: 0, text: '食', reading: 'た' }]);
  assert.deepEqual(suggestReadings('𠀀', 'Japanese', readings), [{ from: 0, text: '𠀀', reading: '' }]);
});

test('Mandarin suggests tone-marked pinyin in simplified and traditional text', () => {
  assert.deepEqual(suggestReadings('重庆', 'Mandarin', {}), [{ from: 0, text: '重庆', reading: 'chóng qìng' }]);
  assert.deepEqual(suggestReadings('重慶', 'Mandarin', {}), [{ from: 0, text: '重慶', reading: 'chóng qìng' }]);
});

test('accepting edits creates escaped annotations and skips blank readings', () => {
  const parts = [{ from: 0, text: '食' }, { from: 3, text: '物' }];
  assert.deepEqual(readingEdits(parts, [' た|ta ', ' '], 10), [{ from: 10, to: 11, insert: '{食|た\\|ta}' }]);
});

test('Arabic uses nearby words as context and only annotates matching original spellings', () => {
  const text = 'قرأ الطالب الكتاب';
  const vocalized = 'قَرَأَ الطَّالِبُ الْكِتَابَ';
  assert.deepEqual(arabicTarget(`Read: ${text}؟`, text.length + 7), {
    from: 6, to: text.length + 6, text, arabic: true,
  });
  assert.deepEqual(arabicReadings(text, vocalized, true).map(({ reading }) => reading), ['qaraʾa', 'aṭṭālibu', 'alkitāba']);
  assert.deepEqual(arabicReadings(text, vocalized, false).map(({ reading }) => reading), vocalized.split(' '));
  assert.deepEqual(arabicReadings('كتاب كبير', 'كِتَابٌ صَغِيرٌ', true).map(({ reading }) => reading), ['kitābun', '']);
});
