import {analysisPanel} from './analysis.js';
import {presentation} from './presentation.js';
import {cleanupPanel} from './cleanup-panel.js';
import {matcher, combine, number} from './filters.js';
import {editor} from './editor.js';
import {registerTypes} from './types.js';
import {viewControls, project} from './views.js';
import {formulaBar} from './formulas.js';

export function enhance(table, cache, settings = {}, messages = {}, live, key, notes) {
  const storage = `advanced-tables:views:${key}`;
  let book = cache.book;
  if (!book) {
    try {
      const raw = live ? live.getViewSetting('views') : key && table.ownerDocument.defaultView.localStorage.getItem(storage);
      if (raw) book = JSON.parse(raw,(k,v) => k === 'filters' ? new Map(v) : k === 'selected' ? new Set(v) : v);
    } catch {}
  }
  const state = {filters:new Map()};
  let snapshot = live?.read();
  const savedFrozen = live?.getViewSetting('frozen');
  const savedBorders = live?.getViewSetting('borders');
  if (Number.isInteger(savedFrozen) && savedFrozen >= 0) state.frozen = savedFrozen;
  if (['Theme','Grid','Rows','Dashed','None'].includes(savedBorders)) state.borders = savedBorders;
  if (!book?.views?.[book.active]) book = {active:0,views:[state]};
  cache.book = book;
  const doc = table.ownerDocument;
  const header = table.tHead.rows[0];
  const count = header.cells.length;
  for (const state of book.views) {
    state.formats = state.formats?.filter(rule => rule.column === '*' || +rule.column < count);
    for (const key of state.filters.keys()) if (Number(key) >= count) state.filters.delete(key);
    if (Number(state.column) >= count) state.column = '*';
    state.groups = (state.groups ?? []).filter(group => {
      group.rules = group.rules.filter(item => !(Number(item.column) >= count));
      return group.rules.length;
    });
  }
  let cleanup = mount(book.views[book.active]);
  return () => cleanup();
  function mount(state) {
  const t = (source, values) => {
    const text = messages[source] ?? source;
    return values ? text.replace(/\{([a-zA-Z]\w*)\}/g, (placeholder, name) =>
      Object.hasOwn(values, name) ? String(values[name]) : placeholder) : text;
  };
  function el(parent, tag, text = '') {
    const node = doc.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }
  const controls = doc.createElement('details');
  controls.className = 'advanced-tools';
  // Touching a disclosure inside the editor can invoke the table context menu.
  controls.oncontextmenu = event => {
    if (event.target.closest('summary')) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  controls.open = cache.open ?? settings.expanded ?? false;
  controls.ontoggle = () => { cache.open = controls.open; };
  if (live) live.toolbar.append(controls);
  else table.before(controls);
  const summary = el(controls, 'summary');
  const stopFormula = live?.calculate && snapshot.editable && formulaBar(live, controls, el, t, notes);
  const bar = el(controls, 'div');
  function select(label, choices, value) {
    const field = el(el(bar, 'label', label), 'select');
    choices.forEach(([key, title]) => { el(field, 'option', title).value = key; });
    field.value = value;
    return field;
  }
  const column = select(t('Filter'), [['*', t('All columns')], ...Array.from(header.cells, (cell, i) =>
    [String(i), `${i+1} · ${snapshot?.rows[0][i] ?? cell.textContent.trim()}`])], state.column ?? '*');
  const query = el(bar, 'input');
  query.type = 'search';
  query.placeholder = t('Contains…');
  query.setAttribute('aria-label', t('Filter rows'));
  query.value = state.filters.get(column.value) ?? '';
  const clear = el(bar, 'button', t('Clear filters'));
  clear.type = 'button';
  const max = Math.max(0, count - 1);
  const frozen = select(t('Freeze'), Array.from({length:max+1}, (_,i) => [String(i),String(i)]),
    String(Math.min(max, Number(state.frozen ?? settings.frozen ?? 0))));
  const borders = select(t('Borders'), [['Theme',t('Theme')],['Grid',t('Grid')],['Rows',t('Rows')],
    ['Dashed',t('Dashed')],['None',t('None')]],
    state.borders ?? settings.borders ?? 'Theme');
  const chips = el(controls,'div');
  const panel = el(controls,'div');
  const advanced = editor(panel,state,column,el,t,filter);
  const warning = el(controls,'span');
  function save() {
    const raw = JSON.stringify(book,(_,v) => v instanceof Map || v instanceof Set ? [...v] : v);
    try {
      if (live) {
        if (live.setViewSetting('views',raw) === false) throw Error();
      } else if (key) doc.defaultView.localStorage.setItem(storage,raw);
      warning.textContent = '';
    } catch { warning.textContent = t('Could not save views'); }
  }
  const layout = viewControls(controls,book,column,el,t,filter,() => {
    cache.open = controls.open;
    dispose();
    cleanup = mount(book.views[book.active]);
  });
  const totals = live && el(controls, 'output');
  if (live) {
    const toggle = el(el(controls,'label',t('Show automatic sums')),'input');
    toggle.type = 'checkbox';
    toggle.checked = state.sums !== false;
    totals.hidden = !toggle.checked;
    toggle.onchange = () => {
      state.sums = toggle.checked;
      totals.hidden = !toggle.checked;
      save();
    };
  }
  function showTotals(values) {
    if (!totals) return;
    totals.textContent = (values ?? []).flatMap((value, i) => value === null ? [] :
      [`Σ ${snapshot.rows[0][i] || i + 1}: ${value}`]).join(' · ');
  }
  showTotals(snapshot?.totals);
  const selection = live && el(live.toolbar,'div');
  if (selection) {
    selection.className = 'advanced-selection';
    selection.setAttribute('role','status');
    // Moving focus out of the grid clears Lode's selection before click.
    selection.onmousedown = event => event.preventDefault();
    showSelection(snapshot);
  }
  function showSelection({rows, selection: cells = []}) {
    selection.replaceChildren();
    selection.hidden = cells.length < 2;
    if (selection.hidden) return;
    el(selection,'span',t('{count} cells selected').replace('{count}',cells.length));
    let sum = 0, n = 0;
    for (const {row,column} of cells) {
      const value = number(rows[row]?.[column]?.trim());
      if (!Number.isFinite(value)) continue;
      sum += value;
      n++;
    }
    if (!n || !Number.isFinite(sum)) return;
    for (const [label,value] of [[t('Sum'),sum],[t('Average'),sum/n]]) {
      const result = String(Number.isInteger(value) ? value : Number(value.toPrecision(15)));
      const button = el(selection,'button',`${label}: ${result}`);
      button.type = 'button';
      button.title = t('Copy result');
      button.onclick = async () => {
        try {
          await doc.defaultView.navigator.clipboard.writeText(result);
          feedback.textContent = ' ✓';
        } catch {
          feedback.textContent = t('Copy failed');
        }
      };
    }
    const feedback = el(selection,'span');
  }
  const display = presentation({table,live,controls,layout,state,frozen,borders,el,t,refresh:filter});
  const style = display.paint;
  let reset = () => {};
  const analysis = analysisPanel(controls,el,t,layout,live);
  function filter(changed = false) {
    const bodies = live ? [] : Array.from(table.tBodies,body => [...body.rows]).flat();
    const rows = live ? snapshot.rows.slice(1).map(row => row.map(text => ({text})))
      : bodies.map(row => Array.from(row.cells,element => ({text:element.textContent,element})));
    const engine = matcher(rows,settings['match-case']);
    engine.changed = changed;
    const filters = [...state.filters].map(([column,a]) => engine.compile({column,a,op:'contains'}));
    const grouped = advanced.compile(engine);
    if (grouped) filters.push(state.exclude ? row => !grouped(row) : grouped);
    const test = combine(filters,'and');
    chips.replaceChildren();
    for (const [key,value] of state.filters) {
      const label = `${column.options[key==='*' ? 0 : Number(key)+1].textContent}: ${value}`;
      const remove = el(chips,'button',label+' ×');
      remove.type = 'button';
      remove.setAttribute('aria-label',t('Remove filter {filter}', {filter:label}));
      remove.onclick = () => {
        state.filters.delete(key);
        if (column.value===key) query.value = '';
        filter();
      };
    }
    clear.disabled = !filters.length && !state.groups.length;
    const hidden = new Set();
    rows.forEach((row,i) => {
      if (!test(row)) hidden.add(i+1);
    });
    const total = rows.length, matches = total - hidden.size;
    reset();
    reset = project(table,rows,hidden,layout,state,live,engine);
    analysis.update(rows,snapshot?.rows[0] ?? Array.from(header.cells,c => c.textContent.trim()),snapshot?.selection);
    edits.takeRecords();
    if (live) live.setHiddenRows([...hidden]);
    else bodies.forEach((row,i) => row.classList.toggle('advanced-hidden',hidden.has(i+1)));
    save();
    const label = t('Table');
    summary.textContent = filters.length
      ? t('{label} · {matches}/{total} · {status}', {label,matches,total,status:t('Filtered')})
      : t('{label} · {matches}/{total}', {label,matches,total});
    style();
  }
  column.onchange = () => {
    state.column = column.value;
    query.value = state.filters.get(column.value) ?? '';
  };
  query.oninput = () => {
    if (query.value) state.filters.set(column.value,query.value);
    else state.filters.delete(column.value);
    filter();
  };
  clear.onclick = () => {
    state.filters.clear();
    state.groups.length = 0;
    state.mode = 'and';
    state.exclude = false;
    query.value = '';
    advanced.draw();
    filter();
  };
  frozen.onchange = () => {
    state.frozen = Number(frozen.value);
    save();
    style();
  };
  borders.onchange = () => {
    state.borders = borders.value;
    save();
    style();
  };
  const edits = new doc.defaultView.MutationObserver(() => {
    Array.from(header.cells).forEach((cell,i) => { column.options[i+1].textContent = `${i+1} · ${cell.textContent.trim()}`; });
    filter(true);
  });
  const removeTypes = registerTypes(live,state,el,t);
  const cleanupTools = snapshot?.editable && live.replaceGrid && live.parseGrid
    ? cleanupPanel(live,controls,el,t) : null;
  const unsubscribe = live?.onChange(() => {
    const next = live.read();
    showSelection(next);
    analysis.selection(next.selection);
    showTotals(next.totals);
    const changed = next.revision !== snapshot.revision;
    snapshot = next;
    if (!changed) return;
    cleanupTools?.refresh();
    snapshot.rows[0].forEach((value,i) => { column.options[i+1].textContent = `${i+1} · ${value}`; });
    filter(true);
  });
  if (!live) edits.observe(table,{childList:true,characterData:true,subtree:true});
  filter();
  function dispose() {
    analysis.dispose();
    cleanupTools?.clear();
    stopFormula?.();
    removeTypes?.();
    controls.ontoggle = null;
    reset();
    unsubscribe?.();
    if (live && !live.signal.aborted) live.setHiddenRows([]);
    edits.disconnect();
    display.dispose();
    controls.remove();
    selection?.remove();
    table.querySelectorAll('.advanced-hidden').forEach(row=>row.classList.remove('advanced-hidden'));
  }
  return dispose;
  }
}
