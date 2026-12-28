const root = 'node_modules/@langle/ja/entries/';
const spelling = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
const han = /\p{Script=Han}/u;

// Keep primary spellings and their first kana reading. The source entries
// also contain alternate spellings, parts of speech, and corpus metadata.
export async function buildJapaneseReadings(read) {
  const { shards } = JSON.parse(await read(`${root}index.json`, 'utf8'));
  const files = await Promise.all(shards.map(({ file }) => read(root + file, 'utf8')));
  const readings = new Map();
  const stems = new Map();
  for (const file of files) {
    for (const [word, [, , pronunciations, classes]] of Object.entries(JSON.parse(file))) {
      const reading = pronunciations[0];
      if (!spelling.test(word) || !han.test(word) || !reading || han.test(reading) || !spelling.test(reading)) continue;
      readings.set(word, reading);
      if (classes.includes('v1') && word.endsWith('る') && reading.endsWith('る') && word.length > 2) {
        stems.set(word.slice(0, -1), reading.slice(0, -1));
      }
    }
  }
  for (const [word, reading] of stems) if (!readings.has(word)) readings.set(word, reading);
  return Object.fromEntries(readings);
}
