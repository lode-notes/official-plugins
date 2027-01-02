import {plan} from './cleanup.js';

export function cleanupPanel(live, parent, el, t) {
  const panel = el(parent,'details');
  panel.className = 'advanced-cleanup';
  el(panel,'summary',t('Data cleanup'));
  el(panel,'small',t('Uses all rows in Markdown order. Clear filters and expand groups before applying.'));
  const form = el(panel,'div');
  const line = el(form,'div');
  const operation = el(el(line,'label',t('Operation')),'select');
  const names = {
    duplicates:t('Remove duplicate rows'), split:t('Split column'), combine:t('Combine columns'),
    extract:t('Extract with regex'), dates:t('Normalize dates'), numbers:t('Normalize numbers'),
    inconsistent:t('Find inconsistent values'), required:t('Validate nonempty values'),
    number:t('Validate numbers'), date:t('Validate ISO dates'), regex:t('Validate with regex'),
    fill:t('Fill missing values'), ids:t('Generate IDs'), sequence:t('Generate dates'),
    auto:t('Autofill pattern'), replace:t('Replace text'), compare:t('Compare tables'), join:t('Join tables')
  };
  for (const [id,name] of Object.entries(names)) el(operation,'option',name).value = id;
  const fields = el(form,'div');
  const actions = el(form,'div');
  const preview = el(actions,'button',t('Preview changes'));
  const apply = el(actions,'button',t('Apply changes'));
  apply.disabled = true;
  const report = el(form,'section');
  report.setAttribute('aria-live','polite');
  const marks = [];
  let inputs, boxes, paste, key;
  function clear() {
    for (const remove of marks.splice(0)) remove();
    report.replaceChildren();
    apply.disabled = true;
    apply.onclick = null;
  }
  function draw() {
    clear();
    fields.replaceChildren();
    inputs = {};
    boxes = [];
    const op = operation.value;
    const headers = live.read().rows[0];
    function field(id,label,initial='',options) {
      const input = inputs[id] = el(el(fields,'label',label),options ? 'select' : 'input');
      if (options) options.forEach(([k,name]) => el(input,'option',name).value = k);
      input.value = initial;
      return input;
    }
    const choices = row => row.map((v,i) => [i,(i+1)+' · '+v]);
    if (op !== 'duplicates' && op !== 'combine') field('c',t('Source column'),0,choices(headers));
    if (op === 'combine') {
      for (const [,name] of choices(headers)) {
        const box = el(el(fields,'label',name),'input');
        box.type = 'checkbox';
        boxes.push(box);
      }
    }
    if (op === 'split' || op === 'combine') field('separator',t('Delimiter'),op === 'split' ? ',' : ' ');
    if (op === 'extract' || op === 'regex') field('value',t('Regex'));
    if (op === 'fill') field('value',t('Value'));
    if (op === 'replace') {
      field('value',t('Find'));
      field('replacement',t('Replace with'));
    }
    if (op === 'numbers') field('order',t('Number format'),'dot',[['dot','1,234.56'],['comma','1.234,56']]);
    if (op === 'dates') field('order',t('Date format'),'mdy',[['mdy',t('MM/DD/YYYY')],['dmy',t('DD/MM/YYYY')]]);
    if (op === 'ids' || op === 'sequence') {
      if (op === 'ids') field('value',t('Prefix'));
      field('start',t('Start'),op === 'ids' ? '1' : '').type = op === 'ids' ? 'text' : 'date';
      field('step',op === 'ids' ? t('Step') : t('Days'),'1').type = 'number';
    }
    if (op === 'auto') el(fields,'small',t('The first two values set the pattern. Only blanks are filled.'));
    if (op === 'compare' || op === 'join') {
      paste = el(el(fields,'label',t('Paste a second table with headers')),'textarea');
      key = field('key',t('Matching column'),0,[]);
      paste.oninput = () => {
        key.replaceChildren();
        const other = live.parseGrid(paste.value);
        if (other?.length) choices(other[0]).forEach(([i,name]) => el(key,'option',name).value = i);
      };
    }
  }
  operation.onchange = draw;
  fields.oninput = fields.onchange = clear;
  panel.ontoggle = () => {
    if (!panel.open) clear();
    else if (!inputs) draw();
  };
  preview.onclick = () => {
    clear();
    if (!inputs) draw();
    const {revision,rows} = live.read();
    const op = operation.value;
    const options = Object.fromEntries(Object.entries(inputs).map(([k,input]) => [k,input.value]));
    options.c = Number(options.c || 0);
    options.columns = boxes.flatMap((box,i) => box.checked ? [i] : []);
    if (op === 'join' || op === 'compare') {
      options.key = Number(key.value);
      options.other = live.parseGrid(paste.value);
    }
    let proposal;
    try { proposal = plan(rows,{op,...options},t); }
    catch (error) { report.textContent = error.message; return; }
    const labels = {
      Remove:t('Remove'), Skipped:t('Skipped'), Different:t('Different'),
      'Only here':t('Only here'), 'Only in pasted table':t('Only in pasted table'),
      'Check value':t('Check value')
    };
    const {result,changes,writable} = proposal;
    const structural = rows.length !== result.length || rows[0].length !== result[0].length;
    const blocked = structural && live.formulas?.().lines.length;
    if (blocked) el(report,'p',t('Remove table formulas before changing rows or columns.'));
    if (result[0].length > rows[0].length) el(report,'p',t('New columns')+' · '+result[0].slice(rows[0].length).join(' | '));
    el(report,'strong',t('Rows to review')+' · '+changes.length);
    const list = el(report,'ol');
    let offset = 0;
    function more() {
      for (const item of changes.slice(offset,offset+50)) {
        const {row,status,before,after,match} = item;
        const entry = el(list,'li');
        if (row) el(entry,'b','#'+(row+1)+' ');
        if (status) el(entry,'mark',labels[status]);
        el(entry,'span',' '+before.join(' | '));
        if (after || match) el(entry,'strong',' → '+(after || match).join(' | '));
      }
      offset += 50;
      show.hidden = offset >= changes.length;
    }
    const show = el(report,'button',t('Show more'));
    show.onclick = more;
    more();
    for (const {row,status} of changes) {
      if (!row || !status) continue;
      const columns = op === 'duplicates' ? rows[0].keys() : [options.c];
      for (const column of columns) marks.push(live.decorate({row,column},'advanced-review'));
    }
    apply.disabled = !writable || !!blocked;
    apply.onclick = () => {
      const ok = structural ? live.replaceGrid(revision,result) : live.edit(revision,
        changes.filter(x => x.after).map(({row,after}) => ({row,column:options.c,value:after[options.c]})));
      clear();
      report.textContent = ok ? t('Changes applied') : t('Check filters and edit access, then preview again.');
    };
  };
  return {clear, refresh() {
    clear();
    if (panel.open) draw();
    else inputs = undefined;
  }};
}
