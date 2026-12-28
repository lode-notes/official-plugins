import { completionRange } from './citations.js';
import { libraryLimit, libraryPath, parseLibrary, searchIndex, suggestions } from './library.js';

export function activate(api) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let cache;
  let pending;
  let nextCheck = 0;

  async function refresh() {
    const path = libraryPath(api.settings);
    const version = await api.files.attachmentVersion(path);
    if (cache?.path === path && cache.version === version) return cache;
    const bytes = await api.files.read(path);
    if (bytes.byteLength > libraryLimit) return undefined;
    if (version !== await api.files.attachmentVersion(path)) return undefined;
    return { path, version, index: searchIndex(parseLibrary(decoder.decode(bytes))) };
  }

  async function getIndex() {
    if (pending) await pending;
    else if (Date.now() >= nextCheck) {
      pending = refresh().then((result) => { cache = result; }, () => { cache = undefined; }).finally(() => {
        nextCheck = Date.now() + 1500;
        pending = undefined;
      });
      await pending;
    }
    return cache?.index;
  }

  return api.editor.registerSuggestions('zotero-citations', async (context) => {
    if (!context.explicit && api.settings['automatic-suggestions'] === false) return null;
    const range = completionRange(context);
    if (!range || context.signal.aborted || api.signal.aborted) return null;
    const index = await getIndex();
    if (!index || context.signal.aborted || api.signal.aborted
      || (!context.explicit && api.settings['automatic-suggestions'] === false)) return null;
    const { from, to, query, braced } = range;
    const items = suggestions(index, query, braced);
    return items.length ? { from, to, items } : null;
  });
}
