import chartCss from '../../lode-offline-charts/src/render.css';
import css from './tables.css';
import { enhance } from './tables.js';

export function activate(api) {
  const doc = api.document;
  const style = doc.createElement('style');
  style.textContent = css + chartCss.replace(/^([^{}]+)\{/gm, (_,selector) =>
    '.advanced-analysis ' + selector.replace('.markdown-body ', '') + '{');
  doc.head.append(style);
  const active = new Map();
  const prefs = new Map();
  let settings = api.settings;
  function attach(table, key, live) {
    if (active.has(table) || !table.tHead?.rows[0]?.cells.length || !table.tBodies.length) return;
    const state = prefs.get(key) ?? { filters: new Map() };
    if (key) {
      prefs.set(key, state);
      if (prefs.size > 128) prefs.delete(prefs.keys().next().value);
    }
    const release = enhance(table, state, settings, TABLE_CATALOGS[settings?.language], live, key, api.notes);
    active.set(table, {release, key, live});
    return () => { active.get(table)?.release(); active.delete(table); };
  }
  const stopReading = api.markdown.registerRenderHook('reading', (root, context) => {
    const cleanups = [...root.querySelectorAll('table')].map((table, i) =>
      attach(table, JSON.stringify([context.path, i, table.tHead?.textContent])));
    return () => cleanups.forEach(cleanup => cleanup?.());
  });

  const stopLive = api.tables?.registerLiveTable(live => attach(live.element, live.viewKey && `live:${live.viewKey}`, live));
  const stopSettings = api.onSettingsChange?.(next => {
    settings = next;
    prefs.clear();
    for (const [table, {release, key, live}] of [...active]) {
      release();
      active.delete(table);
      attach(table, key, live);
    }
  });
  return () => {
    stopLive?.();
    stopReading();
    stopSettings?.();
    for (const {release} of active.values()) release();
    active.clear();
    style.remove();
  };
}
