import { pinyin } from 'pinyin-pro';
import { Converter } from 'opencc-js/t2cn';

const han = /\p{Script=Han}/u;
const kana = /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u;
const leadingKana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+/u;
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu;
const wordSegmenters = {
  Japanese: new Intl.Segmenter('ja', { granularity: 'word' }),
  Mandarin: new Intl.Segmenter('zh', { granularity: 'word' }),
};
const hiragana = (text) => text.replace(/[\u30a1-\u30f6]/gu, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60));
let simplify;

export function pronunciationTarget(line, cursor) {
  for (const { 0: text, index: from } of line.matchAll(cjk)) {
    const to = from + text.length;
    if (from <= cursor && (cursor <= to || /^[ \t、。，！？；：.!?,]$/u.test(line.slice(to, cursor))) &&
      text.length <= 64 && han.test(text)) return { from, to, text, hasKana: kana.test(text) };
  }
}

function japanesePart(segment, index, dictionary) {
  const reading = hiragana(dictionary[segment] ?? '');
  if (!reading) return { from: index, text: segment, reading };
  // Kana already present at the edges do not need a ruby annotation.
  const surface = hiragana(segment);
  let from = 0;
  let to = segment.length;
  let end = reading.length;
  while (kana.test(surface.charAt(from)) && surface[from] === reading[from]) from++;
  while (kana.test(surface.charAt(to - 1)) && surface[to - 1] === reading[end - 1] && end > from + 1) {
    to--;
    end--;
  }
  return { from: index + from, text: segment.slice(from, to), reading: reading.slice(from, end) };
}

export function suggestReadings(text, language, dictionary) {
  const words = language === 'Japanese' && Object.hasOwn(dictionary, text)
    ? [{ segment: text, index: 0 }] : wordSegmenters[language].segment(text);
  const parts = [];
  let covered = 0;
  for (const { segment, index } of words) {
    if (index < covered || !han.test(segment)) continue;
    if (language === 'Japanese') {
      // The word segmenter can split kana belonging to a verb stem into
      // another token, as in 食 + べた. Check dictionary matches with that kana.
      const end = index + segment.length;
      const suffix = leadingKana.exec(text.slice(end))?.[0] ?? '';
      let word = segment;
      for (let length = suffix.length; length > 0; length--) {
        const longer = text.slice(index, end + length);
        if (!Object.hasOwn(dictionary, longer)) continue;
        word = longer;
        break;
      }
      covered = index + word.length;
      parts.push(japanesePart(word, index, dictionary));
    } else {
      simplify ??= Converter({ from: 't', to: 'cn' });
      const reading = pinyin(simplify(segment));
      parts.push({ from: index, text: segment, reading: han.test(reading) ? '' : reading });
    }
  }
  return parts;
}

export function readingEdits(parts, values, offset) {
  return parts.flatMap(({ from, text }, index) => {
    const reading = values[index]?.trim();
    if (!reading || /[\r\n]/u.test(reading)) return [];
    const escaped = reading.replace(/[\\{}|]/gu, '\\$&');
    return [{ from: offset + from, to: offset + from + text.length, insert: `{${text}|${escaped}}` }];
  });
}
