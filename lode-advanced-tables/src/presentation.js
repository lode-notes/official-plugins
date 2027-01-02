export function presentation({table,live,controls,layout,state,frozen,borders,el,t,refresh}) {
  const doc = table.ownerDocument;
  const header = table.tHead.rows[0];
  const prefs = state.presentation ??= {};
  const panel = el(controls,'details');
  el(panel,'summary',t('Presentation'));
  const fields = el(panel,'div');
  const pins = el(fields,'div');
  const look = el(fields,'div');
  const sizing = el(fields,'div');
  const lines = el(fields,'div');
  const reports = el(fields,'div');
  const actions = el(fields,'div');
  function control(parent,label,key,type,initial,choices) {
    const input = el(el(parent,'label',label),type === 'select' ? 'select' : 'input');
    input.setAttribute('aria-label',label);
    if (type === 'select') {
      for (const [id,text] of choices) el(input,'option',text).value = id;
    } else input.type = type;
    if (type === 'number') [input.min,input.max] = choices;
    if (type === 'checkbox') input.checked = !!prefs[key];
    else input.value = prefs[key] ?? initial;
    input.onchange = () => {
      if (type === 'number' && input.value) input.value = Math.min(+input.max,Math.max(+input.min,Math.round(+input.value)));
      prefs[key] = type === 'checkbox' ? input.checked : input.value;
      refresh();
    };
    return input;
  }
  function button(parent,label,action) {
    const node = el(parent,'button',label);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  control(pins,t('Pin header'),'header','checkbox');
  control(pins,t('Pinned data rows'),'rows','number','0',[0,Math.max(0,table.rows.length-1)]);
  control(look,t('Table style'),'preset','select','theme',[
    ['theme',t('Theme')],['accent',t('Accent header')],['ledger',t('Ledger')],['minimal',t('Minimal')]
  ]);
  control(look,t('Density'),'density','select','theme',[
    ['theme',t('Theme')],['compact',t('Compact')],['comfortable',t('Comfortable')]
  ]);
  control(look,t('Zebra stripes'),'stripes','checkbox');
  control(sizing,t('Default row height (px)'),'height','number','',[16,800]);
  const row = el(el(sizing,'label',t('Source row')),'input');
  row.type = 'number';
  row.min = 1;
  row.max = table.rows.length;
  row.value = 1;
  const height = el(el(sizing,'label',t('Row height (px)')),'input');
  height.type = 'number';
  height.min = 16;
  height.max = 800;
  row.onchange = () => {
    row.value = Math.min(+row.max,Math.max(1,Math.round(+row.value)));
    height.value = prefs.heights?.[row.value] ?? '';
  };
  row.onchange();
  height.onchange = () => {
    const heights = prefs.heights ??= {};
    if (height.value) heights[row.value] = Math.min(800,Math.max(16,Math.round(+height.value)));
    else delete heights[row.value];
    row.onchange();
    refresh();
  };
  const color = control(lines,t('Border color'),'color','color','#64748b');
  const thickness = control(lines,t('Thickness (px)'),'thickness','number','',[1,8]);
  button(lines,t('Reset borders'),() => {
    delete prefs.color;
    delete prefs.thickness;
    color.value = '#64748b';
    thickness.value = '';
    borders.value = state.borders = 'Theme';
    refresh();
  });
  control(reports,t('Total row'),'total','checkbox');
  control(reports,t('Summary row'),'summary','checkbox');
  control(actions,t('Print layout'),'print','select','fit',[
    ['fit',t('Fit to page width')],['compact',t('Compact')],['plain',t('Black and white')]
  ]);

  // Keep the original table and all editor-owned children in place.
  const scroll = live ? table.parentElement : doc.createElement('div');
  if (!live) {
    table.before(scroll);
    scroll.append(table);
  }
  scroll.classList.add('advanced-scroll');
  const footer = el(scroll,'div');
  footer.className = 'advanced-footer';
  const exit = button(scroll,t('Exit presentation'),() => finish());
  exit.className = 'advanced-exit';
  exit.hidden = true;
  let presenting = false;
  function escape(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish();
    }
  }
  function finish() {
    if (!presenting) return;
    presenting = false;
    doc.removeEventListener('keydown',escape,true);
    scroll.classList.remove('advanced-presenting');
    if (scroll.hasAttribute('popover')) {
      scroll.hidePopover();
      scroll.removeAttribute('popover');
    }
    exit.hidden = true;
    enter.focus({preventScroll:true});
  }
  const enter = button(actions,t('Presentation mode'),() => {
    presenting = true;
    scroll.classList.add('advanced-presenting');
    exit.hidden = false;
    if (scroll.showPopover && scroll.isConnected) {
      scroll.setAttribute('popover','manual');
      scroll.showPopover();
    }
    doc.addEventListener('keydown',escape,true);
    exit.focus({preventScroll:true});
  });

  const observer = new doc.defaultView.ResizeObserver(position);
  let pinned = [], top = [], styled = [];
  function unpin() {
    for (const cell of pinned) cell.style.removeProperty('--advanced-offset');
    pinned = [];
    for (const node of top) node.style.removeProperty('--advanced-top');
  }
  function position() {
    unpin();
    const visible = layout.visible();
    const widths = visible.map(id => header.cells[id].getBoundingClientRect().width);
    const heights = top.map(node => node.getBoundingClientRect().height);
    const rows = Array.from(table.rows);
    let offset = 0;
    for (let i=0;i<Math.min(+frozen.value,visible.length);i++) {
      for (const row of rows) {
        const cell = row.cells[visible[i]];
        if (!cell) continue;
        cell.style.setProperty('--advanced-offset',offset+'px');
        pinned.push(cell);
      }
      for (const line of footer.children) {
        line.children[i].style.setProperty('--advanced-offset',offset+'px');
      }
      offset += widths[i];
    }
    offset = 0;
    top.forEach((node,i) => {
      node.style.setProperty('--advanced-top',offset+'px');
      offset += heights[i];
    });
    footer.style.gridTemplateColumns = widths.map(w => w+'px').join(' ');
  }
  function reset() {
    observer.disconnect();
    unpin();
    top = [];
    for (const node of styled) {
      node.classList.remove('advanced-stripe');
      node.style.removeProperty('--advanced-height');
    }
    styled = [];
    footer.replaceChildren();
  }
  function paint() {
    reset();
    const {preset='theme',density='theme',print='fit'} = prefs;
    const border = borders.value === 'Theme' ? ({ledger:'Grid',minimal:'Rows'}[preset] ??
      (prefs.color || prefs.thickness ? 'Grid' : 'Theme')) : borders.value;
    table.dataset.advancedBorders = border;
    table.dataset.advancedPreset = preset;
    table.dataset.advancedDensity = density;
    scroll.dataset.advancedPrint = print;
    scroll.style.setProperty('--advanced-count',String(layout.visible().length));
    table.style.setProperty('--advanced-color',prefs.color || '');
    table.style.setProperty('--advanced-stroke',prefs.thickness ? prefs.thickness+'px' : '');
    table.style.setProperty('--advanced-default-height',prefs.height ? prefs.height+'px' : '');
    const rows = Array.from(table.rows);
    const visibleRows = layout.display.map(i => rows[i+1]).filter(Boolean);
    if (prefs.header) top.push(table.tHead);
    top = top.concat(visibleRows.slice(0,+prefs.rows || 0));
    scroll.classList.toggle('advanced-bounded',!!top.length || !!prefs.total || !!prefs.summary);
    if (prefs.stripes) visibleRows.forEach((node,i) => {
      if (i%2) {
        node.classList.add('advanced-stripe');
        styled.push(node);
      }
    });
    for (const [index,value] of Object.entries(prefs.heights ?? {})) {
      const node = rows[index-1];
      if (!node) continue;
      node.style.setProperty('--advanced-height',value+'px');
      styled.push(node);
    }
    for (const total of [true,false]) {
      if (!(total ? prefs.total : prefs.summary)) continue;
      const line = el(footer,'div');
      line.setAttribute('aria-label',total ? t('Total') : t('Summary'));
      for (const id of layout.visible()) {
        const mode = total ? 'sum' : state.columns[id].calc || 'count';
        const prefix = {sum:'Σ',count:'#',avg:'μ'}[mode];
        const cell = el(line,'span',prefix+' '+layout.stats[id][mode]);
        cell.title = layout.columns[id][1]+' · '+({sum:t('Sum'),count:t('Count'),avg:t('Average')})[mode];
      }
    }
    for (const cell of header.cells) observer.observe(cell);
    for (const node of top) observer.observe(node);
    position();
  }
  function dispose() {
    finish();
    reset();
    exit.remove();
    footer.remove();
    scroll.classList.remove('advanced-scroll','advanced-bounded');
    delete scroll.dataset.advancedPrint;
    scroll.style.removeProperty('--advanced-count');
    if (!live && table.parentElement === scroll) scroll.replaceWith(table);
    delete table.dataset.advancedPreset;
    delete table.dataset.advancedDensity;
    delete table.dataset.advancedBorders;
    for (const key of ['color','stroke','default-height']) table.style.removeProperty('--advanced-'+key);
  }
  return {paint,dispose};
}
