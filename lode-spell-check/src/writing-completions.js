import { completionItems, completionRange, dictionaryPath, parseDictionary } from './completions.js';

const dictionaryLimit = 128 * 1024;
const emptyDictionary = new Map();

function wordPrefix(settings) {
  const value = settings['word-prefix'];
  return ['2', '3', '4', '5'].includes(value) ? Number(value) : 3;
}

export function activateCompletions(api) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let cache;

  function dictionary(path) {
    if (!path) return emptyDictionary;
    if (cache?.path === path && Date.now() < cache.expires) return cache.result;
    const entry = { path, expires: Infinity };
    entry.result = api.files.read(path).then((bytes) => {
      if (api.signal.aborted || bytes.byteLength > dictionaryLimit) return emptyDictionary;
      return parseDictionary(decoder.decode(bytes));
    }).catch(() => emptyDictionary).finally(() => { entry.expires = Date.now() + 3000; });
    cache = entry;
    return entry.result;
  }

  return api.editor.registerSuggestions('writing', async (context) => {
    if (api.signal.aborted) return null;
    const settings = api.settings;
    if (settings.completions === false) return null;
    const prefix = wordPrefix(settings);
    const range = completionRange(context, settings.automatic !== false, prefix);
    if (!range) return null;
    const path = dictionaryPath(settings['dictionary-path']);
    const entries = await dictionary(path);
    if (context.signal.aborted || api.signal.aborted) return null;
    const current = api.settings;
    if (current.completions === false || dictionaryPath(current['dictionary-path']) !== path
      || (!context.explicit && (current.automatic === false || (!range.snippet && wordPrefix(current) !== prefix)))) return null;
    const items = completionItems(range, entries, current['note-words'] !== false);
    return items.length ? { from: range.from, to: range.to, items } : null;
  });
}
