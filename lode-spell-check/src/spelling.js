import { t } from './translate.js';

const skipped = new Set([
  'FencedCode', 'CodeBlock', 'InlineCode', 'InlineMath', 'DisplayMath', 'HTMLBlock', 'HTMLTag',
  'Comment', 'CommentBlock', 'ObsidianInlineComment', 'ObsidianBlockComment', 'ProcessingInstruction',
  'Autolink', 'URL', 'LinkReference', 'LinkLabel', 'LinkTitle', 'WikiImage', 'WikiLink',
  'NoteTag', 'TextAttributeSuffix', 'PluginBlockLiteral', 'PluginBlockFence', 'Entity', 'TaskMarker',
]);
const wordCharacter = /[\p{L}\p{M}\p{N}'’]/u;
const proseWord = /^\p{L}[\p{L}\p{M}'’]*$/u;

function normalizeWord(word) {
  return word.normalize('NFC').replaceAll('’', "'");
}

export function parsePersonalWords(value) {
  const words = new Map();
  for (const [index, line] of value.split(/\r?\n/u).entries()) {
    const entry = line.trim();
    if (!entry) continue;
    const word = normalizeWord(entry);
    if (entry.length > 64 || !proseWord.test(word)) {
      throw new Error(t('Enter one word of up to 64 characters on line {line}.', { line: index + 1 }));
    }
    const key = word.toLowerCase();
    if (!words.has(key)) words.set(key, entry);
  }
  return words;
}

export function misspellings(doc, visibleRanges, tree, bodyStart, segmenter, isCorrect) {
  const results = [];
  for (const range of visibleRanges) {
    let start = Math.max(range.from, bodyStart);
    const end = Math.min(range.to, tree.length);
    if (start >= end) continue;

    const scan = (from, to) => {
      for (const { segment, index, isWordLike } of segmenter.segment(doc.sliceString(from, to))) {
        if (!isWordLike || segment.length > 64 || !proseWord.test(segment)) continue;
        const wordStart = from + index;
        const wordEnd = wordStart + segment.length;
        if ((wordStart === range.from && wordCharacter.test(doc.sliceString(Math.max(0, wordStart - 1), wordStart)))
          || (wordEnd === end && wordCharacter.test(doc.sliceString(wordEnd, wordEnd + 1)))) continue;
        if (!isCorrect(normalizeWord(segment))) results.push({ from: wordStart, to: wordEnd });
      }
    };

    tree.iterate({ from: start, to: end, enter(node) {
      if (!skipped.has(node.name)) return;
      if (start < node.from) scan(start, Math.min(node.from, end));
      start = Math.max(start, node.to);
      return false;
    } });
    if (start < end) scan(start, end);
  }
  return results;
}
