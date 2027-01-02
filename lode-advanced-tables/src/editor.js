import {combine, options} from './filters.js';

export function editor(parent, state, column, el, t, refresh) {
  const groups = state.groups ??= [];
  const types = options(t);
  const checks = new Map();
  const modes = [['and',t('AND')],['or',t('OR')]];
  const blank = () => ({column:column.value, op:'contains', a:'', b:'', selected:new Set()});
  function button(root, text, action) {
    const node = el(root,'button',text);
    node.type = 'button';
    node.onclick = () => { action(); draw(); refresh(); };
  }
  function select(root, label, choices, value, change) {
    const field = el(el(root,'label',label),'select');
    for (const [key,title] of choices) el(field,'option',title).value = key;
    field.value = value;
    field.onchange = () => { change(field.value); refresh(); };
    return field;
  }
  function checkbox(root, label, value, change) {
    const wrap = el(root,'label');
    const box = el(wrap,'input');
    box.type = 'checkbox';
    box.checked = value;
    el(wrap,'span',label);
    box.onchange = () => { change(box.checked); refresh(); };
  }
  function rule(root, group, item) {
    const line = el(root,'div');
    const col = select(line,t('Filter'),Array.from(column.options, o => [o.value,o.textContent]),item.column,value => {
      item.column = value;
      item.selected.clear();
      draw();
    });
    const op = select(line,t('Condition'),[],item.op,value => {
      Object.assign(item,blank(),{op:value, column:item.column});
      draw();
    });
    let type, range;
    for (const [label,choices] of types) {
      const section = el(op,'optgroup');
      section.label = label;
      for (const [key,title,input,pair] of choices) {
        el(section,'option',title).value = key;
        if (item.op === key) { type = input; range = pair; }
      }
    }
    op.value = item.op;
    if (['values','duplicate'].includes(item.op)) {
      col.options[0].disabled = true;
      if (item.column === '*') item.column = col.value = '0';
    }
    const optional = ['tag','link'].includes(item.op);
    function input(key,label) {
      const field = el(line,'input');
      field.type = type;
      if (type === 'number') field.step = 'any';
      field.value = item[key];
      field.setAttribute('aria-label',label);
      field.placeholder = label;
      field.oninput = () => { item[key] = field.value; refresh(); };
    }
    if (type) input('a',optional ? t('Optional value') : t('Value'));
    if (range) input('b',t('Upper bound'));
    checkbox(line,t('Exclude'),item.exclude,value => item.exclude = value);
    button(line,t('Remove condition'),() => {
      group.rules.splice(group.rules.indexOf(item),1);
      if (!group.rules.length) groups.splice(groups.indexOf(group),1);
      if (!groups.length) state.exclude = false;
    });
    const error = el(line,'span');
    error.setAttribute('role','status');
    let list, search;
    if (item.op === 'values') {
      search = el(line,'input');
      search.type = 'search';
      search.placeholder = t('Search values');
      search.setAttribute('aria-label',search.placeholder);
      list = el(line,'div');
      list.className = 'advanced-values';
      search.oninput = () => refresh();
    }
    checks.set(item, engine => {
      error.textContent = '';
      if (list) {
        if (list.dataset.search !== search.value || engine.changed) {
          const term = engine.fold(search.value);
          const entries = [...engine.values(item.column)].filter(([key]) => key.includes(term));
          list.dataset.search = search.value;
          list.replaceChildren();
          for (const [key,{text}] of entries) checkbox(list,text || t('Is empty'),item.selected.has(key),
            on => on ? item.selected.add(key) : item.selected.delete(key));
        }
        if (!item.selected.size) return;
      }
      if (type && !optional && (!item.a || (range && !item.b))) return;
      if (range && (type === 'number' ? +item.a > +item.b : item.a > item.b)) {
        error.textContent = t('Invalid range');
        return;
      }
      try { return engine.compile(item); }
      catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
        error.textContent = t('Invalid regex');
      }
    });
  }
  function draw() {
    checks.clear();
    parent.replaceChildren();
    if (groups.length > 1) select(parent,t('Combine groups'),modes,state.mode ?? 'and',v => state.mode = v);
    for (const group of groups) {
      const root = el(parent,'fieldset');
      select(root,t('Combine conditions'),modes,group.mode,v => group.mode = v);
      for (const item of group.rules) rule(root,group,item);
      button(root,t('Add condition'),() => group.rules.push(blank()));
    }
    button(parent,groups.length ? t('Add group') : t('Add condition'),() => groups.push({mode:'and',rules:[blank()]}));
    if (groups.length) checkbox(parent,t('Exclude matching rows'),state.exclude,v => state.exclude = v);
  }
  draw();
  return {
    draw,
    compile(engine) {
      const active = [];
      for (const group of groups) {
        const tests = group.rules.map(item => checks.get(item)(engine)).filter(Boolean);
        if (tests.length) active.push(combine(tests,group.mode));
      }
      return active.length ? combine(active,state.mode) : null;
    }
  };
}
