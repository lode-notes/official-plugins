import { glossaryMatcher } from '../../shared/glossary-links.mjs';
import { automaticGlossary } from './glossary.js';

export function registerAutomaticLinks(api) {
  if (!api.notes) return;
  let stop;
  function update(settings) {
    if (settings?.['automatic-glossary-links'] !== true) {
      stop?.();
      stop = undefined;
    } else if (!stop) {
      stop = start();
    }
  }

  function start() {
    const cache = new Map();
    const mounts = new Set();
    const decoder = api.document.createElement('textarea');
    const decodeText = (text) => {
      decoder.innerHTML = text.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      return decoder.value;
    };
    let entries = [];
    let matcher;
    const onIndex = ({ documents }) => {
      const paths = new Set();
      for (const { path, source } of documents) {
        paths.add(path);
        if (cache.get(path)?.source !== source) cache.set(path, { source, ...automaticGlossary(source, path, decodeText) });
      }
      for (const path of cache.keys()) if (!paths.has(path)) cache.delete(path);
      const next = [...cache.values()].flatMap((note) => note.entries);
      if (next.length !== entries.length || next.some((entry, index) => entry !== entries[index])) {
        entries = next;
        matcher = glossaryMatcher(entries);
      }
      for (const refresh of mounts) refresh();
    };
    let unwatch;
    try {
      unwatch = api.notes.watchIndex(onIndex);
    } catch {
      // Without project read access, explicit glossary references still work.
      return;
    }
    const unhook = api.markdown.registerRenderHook('reading', (root, { path, scope }) => {
      if (scope !== 'note') return;
      let current;
      let restore;
      const refresh = () => {
        const next = cache.get(path)?.enabled ? matcher : undefined;
        if (next === current) return;
        restore?.();
        current = next;
        restore = next?.(root, ({ path, anchor }) => {
          const link = root.ownerDocument.createElement('a');
          link.href = '#';
          link.dataset.kind = 'link';
          link.dataset.target = `/${path.split('/').map(encodeURIComponent).join('/')}#${encodeURIComponent(anchor)}`;
          return link;
        });
      };
      mounts.add(refresh);
      refresh();
      return () => {
        mounts.delete(refresh);
        restore?.();
      };
    });
    return () => { unhook(); unwatch(); };
  }

  update(api.settings);
  api.onSettingsChange?.(update);
}
