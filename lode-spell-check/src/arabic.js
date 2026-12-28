const word = /(?:(?=\p{L})\p{Script=Arabic}\p{M}*)+/gu;
const phrase = new RegExp(`${word.source}(?:[ \\t]+${word.source})*`, 'gu');
const vowelMarks = /[\u064b-\u0652\u0670]/gu;
const spelling = (text) => text.normalize('NFC').replace(vowelMarks, '');

export function arabicTarget(line, cursor) {
  for (const { 0: text, index: from } of line.matchAll(phrase)) {
    const to = from + text.length;
    if (from <= cursor && (cursor <= to || /^[ \t،؛؟.!?,]$/u.test(line.slice(to, cursor))) &&
      text.length <= 192) return { from, to, text, arabic: true };
  }
}

const consonants = {
  أ: 'ʾ', إ: 'ʾ', ء: 'ʾ', ؤ: 'ʾ', ئ: 'ʾ', آ: 'ʾā', ب: 'b', ت: 't', ث: 'th', ج: 'j',
  ح: 'ḥ', خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 'ṣ', ض: 'ḍ',
  ط: 'ṭ', ظ: 'ẓ', ع: 'ʿ', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n',
  ه: 'h', و: 'w', ي: 'y', ا: 'ā', ى: 'ā', ة: 'h', ٱ: 'a', ـ: '',
};
const vowels = { 'َ': 'a', 'ِ': 'i', 'ُ': 'u', 'ً': 'an', 'ٍ': 'in', 'ٌ': 'un', 'ٰ': 'ā' };
const longVowels = { 'aا': 'ā', 'aى': 'ā', 'iي': 'ī', 'uو': 'ū' };

function romanize(text) {
  const units = [...text.normalize('NFC').matchAll(/(\p{L})(\p{M}*)/gu)];
  let reading = '';
  for (let index = 0; index < units.length; index++) {
    const [, letter, marks] = units[index];
    let sound = consonants[letter];
    if (sound === undefined) return '';
    let vowel = [...marks].map((mark) => vowels[mark] ?? '').join('');
    if (!index && /[اٱ]/u.test(letter)) sound = vowel ? '' : 'a';
    const [, next, nextMarks] = units[index + 1] ?? [];
    if (index === 1 && letter === 'ل' && /[اٱ]/u.test(units[0][1]) && nextMarks?.includes('ّ')) sound = '';
    if (letter === 'ة' && vowel) sound = 't';
    if (marks.includes('ّ')) sound += sound;

    const long = nextMarks === '' && longVowels[vowel + next];
    if (long || (vowel === 'an' && /^(?:ا|ى)$/u.test(next ?? '') && !nextMarks)) {
      vowel = long || vowel;
      index++;
    }
    reading += sound + vowel;
  }
  return reading;
}

export function arabicReadings(text, vocalized, latin) {
  const original = [...text.matchAll(word)];
  const suggested = [...vocalized.matchAll(word)];
  return original.map(({ 0: base, index: from }, index) => {
    const reading = suggested.length === original.length ? suggested[index][0] : '';
    const matched = reading && spelling(reading) === spelling(base) && /[\u064b-\u0652\u0670]/u.test(reading);
    return { from, text: base, reading: matched ? (latin ? romanize(reading) : reading) : '' };
  });
}
