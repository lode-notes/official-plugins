export const types = t => [
  ['',t('None')], ['text',t('Text')], ['number',t('Number')], ['currency',t('Currency')],
  ['percentage',t('Percentage')], ['date',t('Date')], ['time',t('Time')],
  ['duration',t('Duration')], ['checkbox',t('Checkbox')], ['dropdown',t('Dropdown')],
  ['multi',t('Multi-select')], ['rating',t('Rating')], ['progress',t('Progress bar')],
  ['url',t('URL')], ['email',t('Email')], ['note',t('Internal note link')],
  ['tags',t('Tags')], ['formula',t('Formula')]
];

const split = value => value.split(',').map(s => s.trim()).filter(Boolean);

function field(form,config,value,el,t) {
  const {type} = config;
  if (['dropdown','multi','rating'].includes(type)) {
    const multi = type === 'multi';
    const selected = multi ? split(value) : [value];
    const options = type === 'rating' ? ['1','2','3','4','5'] : split(config.choices ?? '');
    const group = el(form,multi ? 'fieldset' : 'select');
    const checks = [];
    for (const item of new Set([...options,...selected])) {
      if (multi) {
        const label = el(group,'label');
        const check = el(label,'input');
        check.type = 'checkbox';
        check.value = item;
        check.checked = selected.includes(item);
        checks.push(check);
        el(label,'span',item);
      } else {
        const option = el(group,'option',type === 'rating' && /^[1-5]$/.test(item) ? '★'.repeat(+item) : item || t('None'));
        option.value = item;
      }
    }
    if (!multi) group.value = value;
    return () => multi ? checks.filter(c => c.checked).map(c => c.value).join(', ') : group.value;
  }
  const input = el(form,'input');
  if (type === 'checkbox') {
    input.type = 'checkbox';
    input.checked = /^\[x\]$/i.test(value);
    return () => input.checked ? '[x]' : '[ ]';
  }
  if (type === 'progress') {
    input.type = 'range';
    input.value = String(parseFloat(value) || 0);
    const output = el(form,'output');
    input.oninput = () => output.value = `${input.value}%`;
    input.oninput();
    return () => output.value;
  }
  if (type === 'currency') {
    const symbol = el(form,'input');
    symbol.placeholder = '$';
    symbol.setAttribute('aria-label',t('Currency symbol'));
    const prefix = value.match(/^[^\d+.-]*/)[0];
    symbol.value = prefix;
    input.type = 'number';
    input.step = 'any';
    input.value = value.slice(prefix.length);
    return () => input.value && symbol.value + input.value;
  }
  if (type === 'formula') el(form,'small',t('Use TBLFM and Recalculate table formulas in Lode.'));
  input.type = type === 'percentage' ? 'number' : ['number','date','time','url','email'].includes(type) ? type : 'text';
  if (['number','time'].includes(input.type)) input.step = 'any';
  if (type === 'duration') {
    input.pattern = '\\d+:[0-5]\\d(:[0-5]\\d)?';
    input.placeholder = '36:00:00';
  }
  if (type === 'percentage') el(form,'span','%');
  input.value = type === 'percentage' ? value.replace(/%$/,'') :
    type === 'note' ? value.replace(/^\[\[(.*)\]\]$/,'$1') : value;
  return () => {
    const text = input.value.trim();
    if (!text) return '';
    if (type === 'percentage') return `${text}%`;
    if (type === 'note') return `[[${text.replace(/^\[\[(.*)\]\]$/,'$1')}]]`;
    if (type === 'tags') return text.split(/[,\s]+/).filter(Boolean).map(s => '#' + s.replace(/^#+/,'')).join(' ');
    return text;
  };
}

export function registerTypes(live,state,el,t) {
  if (!live?.registerEditor) return;
  const labels = new Map(types(t));
  let dialog;
  const unregister = live.registerEditor(({row,column}) => {
    const type = state.columns[column]?.type;
    if (['dropdown','multi'].includes(type) && !split(state.columns[column].choices ?? '').length) return false;
    return row > 0 && !!type && type !== 'text' && labels.has(type);
  }, ({row,column}) => {
    const {revision,rows} = live.read();
    const config = state.columns[column];
    const value = rows[row][column];
    dialog?.remove();
    const box = dialog = el(live.toolbar.ownerDocument.body,'dialog');
    box.className = 'advanced-cell-editor';
    box.onclose = () => box.remove();
    const form = el(box,'form');
    const label = `${rows[0][column]} · ${labels.get(config.type)}`;
    box.setAttribute('aria-label',label);
    el(form,'strong',label);
    if (value) el(form,'code',value);
    const read = field(form,config,value,el,t);
    const control = form.querySelector('input,select');
    control?.setAttribute('aria-label',label);
    const error = el(form,'output');
    function save(next) {
      if (next === value || live.edit(revision,[{row,column,value:next}])) box.remove();
      else error.textContent = t('Could not save. Reopen the cell and try again.');
    }
    const actions = el(form,'div');
    const submit = el(actions,'button',t('Save'));
    submit.type = 'submit';
    submit.disabled = true;
    form.oninput = form.onchange = () => submit.disabled = false;
    form.onsubmit = event => {
      event.preventDefault();
      if (!submit.disabled) save(read());
    };
    for (const [title,action] of [[t('Clear'),() => save('')],[t('Cancel'),() => box.remove()]]) {
      const button = el(actions,'button',title);
      button.type = 'button';
      button.onclick = action;
    }
    box.showModal();
    control?.focus();
  });
  return () => { dialog?.remove(); unregister(); };
}
