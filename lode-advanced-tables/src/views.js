import {arrange} from './arrange.js';
import {number} from './filters.js';
import {types} from './types.js';
import {format,formatControls} from './format.js';

export function viewControls(root,book,column,el,t,refresh,switchView) {
  const state = book.views[book.active];
  const tabs = el(root,'div');
  tabs.className = 'advanced-tabs';
  function button(parent,label,action) {
    const node = el(parent,'button',label);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  book.views.forEach((view,i) => {
    const tab = button(tabs,view.name || t('All items'),() => {
      if (i === book.active) return;
      book.active = i;
      switchView();
    });
    tab.setAttribute('aria-pressed',String(i === book.active));
  });
  const name = el(tabs,'input');
  name.placeholder = t('View name');
  name.setAttribute('aria-label',name.placeholder);
  name.maxLength = 80;
  function submit(copy) {
    const title = name.value.trim();
    if (!title || book.views.some(v => (v.name || t('All items')) === title)) {
      name.setCustomValidity(t('Enter a unique view name'));
      name.reportValidity();
      return;
    }
    if (copy) {
      book.active = book.views.length;
      book.views.push({...structuredClone(state),name:title});
    } else state.name = title;
    switchView();
  }
  name.oninput = () => name.setCustomValidity('');
  name.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submit(true); } };
  const add = button(tabs,'+',() => submit(true));
  add.title = t('Save as new view');
  add.setAttribute('aria-label',add.title);
  button(tabs,t('Rename'),() => submit(false));
  if (book.views.length > 1) button(tabs,t('Delete view'),() => {
    if (!root.ownerDocument.defaultView.confirm(t('Delete this view?'))) return;
    book.views.splice(book.active,1);
    book.active = 0;
    switchView();
  });

  const fields = el(root,'div');
  const columns = Array.from(column.options).slice(1).map(o => [o.value,o.textContent]);
  const ids = columns.map((_,i) => i);
  let order = state.order = [...new Set([...(state.order ?? []).filter(i => ids.includes(i)),...ids])];
  const options = state.columns ??= {};
  const visible = () => order.filter(i => !options[i]?.hidden);
  if (!visible().length) options[0].hidden = false;
  function select(parent,label,choices,value,change) {
    const input = el(el(parent,'label',label),'select');
    input.setAttribute('aria-label',label);
    for (const [key,text] of choices) el(input,'option',text).value = key;
    input.value = value;
    input.onchange = () => { change(input.value); refresh(); };
  }
  const sorts = state.sorts = (state.sorts ?? [{column:state.sort,direction:state.direction}])
    .filter(rule => columns[rule.column]);
  const levels = state.levels = (state.levels ?? [state.group]).filter(id => columns[id]);
  if (!columns[state.subtotal]) state.subtotal = '';
  state.collapsed ??= [];
  function rules() {
    fields.replaceChildren();
    function picker(label,used,index,change) {
      const choices = columns.filter(([id]) => id === used[index] || !used.includes(id));
      if (!choices.length) return;
      const line = el(fields,'div');
      select(line,label,[['',t('None')],...choices],used[index] ?? '',v => { change(v); rules(); });
      return line;
    }
    const keys = sorts.map(rule => rule.column);
    [...sorts,null].forEach((rule,i) => {
      const line = picker(i ? t('Then by') : t('Sort by'),keys,i,v => {
        if (v === '') sorts.splice(i,1);
        else sorts[i] = {...rule,column:v};
      });
      if (!rule) return;
      select(line,t('Direction'),[['asc',t('Ascending')],['desc',t('Descending')]],rule.direction ?? 'asc',v => rule.direction = v);
      select(line,t('Order'),[['natural',t('Natural')],['date',t('Dates')],['custom',t('Custom')]],
        rule.mode ?? 'natural',v => { rule.mode = v; rules(); });
      if (rule.mode === 'custom') {
        const input = el(el(line,'label',t('Values in order (comma-separated)')),'input');
        input.value = rule.custom ?? '';
        input.oninput = () => { rule.custom = input.value; refresh(); };
      }
      select(line,t('Empty cells'),[['last',t('Last')],['first',t('First')]],rule.empty ?? 'last',v => rule.empty = v);
    });
    [...levels,null].forEach((_,i) => picker(i ? t('Subgroup by') : t('Group by'),levels,i,v => {
      if (v === '') levels.splice(i,1);
      else levels[i] = v;
      state.collapsed = [];
    }));
    if (levels.length) select(fields,t('Subtotal'),[['',t('None')],...columns],state.subtotal,v => state.subtotal = v);
  }
  rules();
  const details = el(root,'details');
  el(details,'summary',t('Columns'));
  const list = el(details,'div');
  const temporary = el(el(details,'label',t('Temporary column order')),'input');
  temporary.type = 'checkbox';
  temporary.onchange = () => {
    order = temporary.checked ? state.order.slice() : state.order;
    draw();
    refresh();
  };
  button(details,t('Restore source order'),() => {
    order.splice(0,order.length,...ids);
    draw();
    refresh();
  });
  const result = el(root,'output');
  function draw() {
    list.replaceChildren();
    order.forEach((id,index) => {
      const config = options[id] ??= {};
      const line = el(list,'div');
      const label = el(line,'label');
      const check = el(label,'input');
      check.type = 'checkbox';
      check.checked = !config.hidden;
      check.disabled = check.checked && visible().length === 1;
      el(label,'span',columns[id][1]);
      check.onchange = () => { config.hidden = !check.checked; draw(); refresh(); };
      select(line,t('Column type'),types(t),config.type ?? '',type => { config.type = type; draw(); });
      if (['dropdown','multi'].includes(config.type)) {
        const choices = el(el(line,'label',t('Options (comma-separated)')),'input');
        choices.value = config.choices ?? '';
        choices.oninput = () => { config.choices = choices.value; refresh(); };
      }
      if (config.type === 'formula') el(line,'small',t('Use TBLFM and Recalculate table formulas in Lode.'));
      for (const delta of [-1,1]) {
        const move = button(line,delta < 0 ? '↑' : '↓',() => {
          order.splice(index,1);
          order.splice(index+delta,0,id);
          draw();
          refresh();
        });
        move.disabled = order[index+delta] === undefined;
        move.title = delta < 0 ? t('Move left') : t('Move right');
        move.setAttribute('aria-label',move.title);
      }
      const width = el(el(line,'label',t('Width (px)')),'input');
      width.type = 'number';
      width.min = 40;
      width.max = 2000;
      width.value = config.width ?? '';
      width.onchange = () => {
        config.width = width.value ? Math.min(2000,Math.max(40,+width.value)) : undefined;
        width.value = config.width ?? '';
        refresh();
      };
      select(line,t('Highlight'),[['',t('None')],['contains',t('Contains…')],['lt','<'],['gt','>']],
        config.op ?? '',v => { config.op = v; draw(); });
      if (config.op) {
        const value = el(line,'input');
        value.setAttribute('aria-label',t('Value'));
        value.value = config.value ?? '';
        value.oninput = () => { config.value = value.value; refresh(); };
      }
      select(line,t('Calculation'),[['',t('None')],['count',t('Count')],['sum',t('Sum')],['avg',t('Average')]],
        config.calc ?? '',v => config.calc = v);
    });
  }
  draw();
  formatControls(root,state,columns,{el,t,button,select,refresh});
  return {visible,result,columns,refresh,t};
}

// CSS order preserves source coordinates, editor nodes and undo history.
export function project(table,rows,hidden,layout,state,live,engine) {
  const visible = layout.visible();
  const undo = [];
  const indices = rows.map((_,i) => i).filter(i => !hidden.has(i+1));
  const text = (i,col) => rows[i][col]?.text.trim() ?? '';
  const display = arrange(indices,text,state,hidden);
  const grid = state.levels.length || state.sorts.length || visible.length !== layout.columns.length ||
    visible.some((id,i) => id !== i || state.columns[id].width);
  if (grid) {
    table.classList.add('advanced-grid');
    table.style.setProperty('--advanced-columns',visible.map(id => {
      const width = state.columns[id].width;
      return width ? `${width}px` : 'minmax(9em,1fr)';
    }).join(' '));
  }
  const elements = Array.from(table.rows);
  display.forEach((item,rank) => {
    if (!item.key) {
      if (grid) elements[item.index+1]?.style.setProperty('--advanced-rank',String(rank));
      return;
    }
    // Flex siblings never enter HTMLTableElement.rows or shift editor coordinates.
    const row = elements[item.first+1];
    row.dataset.advancedGroup = item.label || '—';
    const toggle = table.ownerDocument.createElement('button');
    toggle.type = 'button';
    toggle.className = 'advanced-group';
    toggle.style.order = String(rank);
    toggle.style.paddingInlineStart = `${item.depth * 1.5 + .5}em`;
    toggle.setAttribute('aria-expanded',String(!item.closed));
    toggle.textContent = `${item.closed ? '▶' : '▼'} ${item.label || '—'}`;
    if (item.total !== null) {
      const total = table.ownerDocument.createElement('span');
      total.textContent = `${layout.t('Total')}: ${item.total}`;
      toggle.append(total);
    }
    toggle.onclick = () => {
      if (item.closed) state.collapsed = state.collapsed.filter(key => key !== item.key);
      else state.collapsed.push(item.key);
      layout.refresh();
    };
    row.parentElement.append(toggle);
    undo.push(() => toggle.remove());
  });
  const results = [];
  layout.stats = [];
  layout.columns.forEach(([,title],id) => {
    const config = state.columns[id];
    const rank = visible.indexOf(id);
    const values = [];
    elements.forEach((row,i) => {
      const cell = row.cells[id];
      if (!cell) return;
      if (grid) {
        if (rank < 0) cell.classList.add('advanced-column-hidden');
        else cell.style.setProperty('--advanced-rank',String(rank));
      }
      if (!i || !rows[i-1] || hidden.has(i)) return;
      const value = text(i-1,id);
      if (config.type === 'progress' && /^\d+(?:\.\d+)?%?$/.test(value) && parseFloat(value) <= 100) {
        const cls = 'advanced-progress';
        if (live?.decorate) undo.push(live.decorate({row:i,column:id},cls));
        else cell.classList.add(cls);
        cell.style.setProperty('--advanced-progress',`${parseFloat(value)}%`);
        undo.push(() => {
          cell.style.removeProperty('--advanced-progress');
          if (!live?.decorate) cell.classList.remove(cls);
        });
      }
      if ((config.calc || state.presentation?.total || state.presentation?.summary) && value) values.push(value);
      if (!config.op || !config.value || !value) return;
      const match = config.op === 'contains' ? value.toLowerCase().includes(config.value.toLowerCase())
        : config.op === 'lt' ? +value < +config.value : +value > +config.value;
      if (!match) return;
      if (live?.decorate) undo.push(live.decorate({row:i,column:id},'advanced-highlight'));
      else cell.classList.add('advanced-highlight');
    });
    if (!config.calc && !state.presentation?.total && !state.presentation?.summary) return;
    const numbers = values.map(number).filter(Number.isFinite);
    const sum = numbers.reduce((a,b) => a+b,0);
    layout.stats[id] = {count:values.length, sum:numbers.length ? Number(sum.toPrecision(15)) : '—',
      avg:numbers.length ? Number((sum/numbers.length).toPrecision(15)) : '—'};
    if (!config.calc) return;
    const stats = layout.stats[id];
    results.push(`${title}: ${config.calc === 'count' ? `# ${stats.count}` :
      config.calc === 'sum' ? `Σ ${stats.sum}` : `μ ${stats.avg}`}`);
  });
  const order = display.filter(item => !item.key && !hidden.has(item.index+1)).map(item => item.index);
  layout.display = order;
  if (state.formats.length) {
    format(state.formats,rows,order,elements,visible,engine,live,undo);
  }
  layout.result.textContent = results.join(' · ');
  return () => {
    undo.forEach(dispose => dispose());
    table.classList.remove('advanced-grid');
    table.style.removeProperty('--advanced-columns');
    for (const row of elements) {
      delete row.dataset.advancedGroup;
      row.style.removeProperty('--advanced-rank');
      for (const cell of row.cells) {
        cell.style.removeProperty('--advanced-rank');
        cell.classList.remove('advanced-column-hidden','advanced-highlight');
      }
    }
  };
}
