export const defaultSpeed = 160;
export const minSpeed = 40;
export const maxSpeed = 600;
export const speedStep = 20;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function readingSpeed(value) {
  return Number.isFinite(value) ? clamp(Math.round(value), minSpeed, maxSpeed) : defaultSpeed;
}

// Dense structures take longer to read even when their visible text is short.
export function readingEffort(text, { codeLines = 0, tableCells = 0 } = {}) {
  const words = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? []).length;
  if (codeLines) return Math.max(words, codeLines * 5) * 1.6;
  if (tableCells) return Math.max(words, tableCells * 3) * 1.5;
  return Math.max(words, 8);
}

export function pixelsPerSecond(blocks, position, wpm) {
  // Block ends are ordered by vertical position. Use the next block at a gap.
  let first = 0;
  let last = blocks.length;
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (blocks[middle].end > position) last = middle;
    else first = middle + 1;
  }
  const block = blocks[Math.min(first, blocks.length - 1)];
  if (!block) return wpm * 18 / 60;
  const pixelsPerWord = clamp(block.height / block.effort, 1.3, 28);
  return wpm * pixelsPerWord / 60;
}
