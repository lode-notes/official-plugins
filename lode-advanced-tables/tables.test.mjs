import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { enhance } from './src/tables.js';
import { matcher } from './src/filters.js';
import { arrange } from './src/arrange.js';

for (const live of [true,false]) test(`stock rules compose and unload cleanly (live=${live})`, t => {
  const {table,clean,host,root} = fixture(t,live);
  clean();
  const cells = [...table.rows].slice(1).map(row => row.cells[1]);
  cells.forEach((cell,i) => cell.textContent = ['100','8','0'][i]);
  const original = table.textContent;
  const cache = {};
  const stop = enhance(table,cache,{}, {},host);
  const add = () => [...root.querySelectorAll('button')].find(b => b.textContent === 'Add rule').click();
  function choose(op) {
    add();
    const input = [...root.querySelectorAll('select[aria-label="Condition"]')].at(-1);
    input.value = op;
    input.onchange();
    const column = [...root.querySelectorAll('select[aria-label="Column"]')].at(-1);
    column.value = '1';
    column.onchange();
    return column.closest('div');
  }
  choose('scale');
  assert.equal(cells[0].style.getPropertyValue('--advanced-fill'),'rgb(255,204,128)');
  assert.equal(cells[2].style.getPropertyValue('--advanced-fill'),'rgb(219,234,254)');
  choose('bar');
  assert.match(cells[1].style.getPropertyValue('--advanced-bar'),/8%/);
  const line = choose('formula');
  const field = line.querySelector('input[placeholder]');
  field.value = '=B < 10';
  field.oninput();
  line.querySelector('input[type=checkbox]').click();
  assert.equal(table.querySelectorAll('td.advanced-fill').length,7);
  stop();
  assert.equal(table.querySelectorAll('.advanced-fill,.advanced-bar,[style*="--advanced-"]').length,0);
  assert.equal(table.textContent,original);
  const again = enhance(table,cache,{}, {},host);
  assert.equal(table.querySelectorAll('td.advanced-fill').length,7);
  again();
});

test('sort priority, natural numbers, custom ranks, dates and independent blank placement', () => {
  const rows = [['Low','Item 10','2027-01-01'],['High','Item 3',''],['Low','Item 2','2026-12-31'],['Other','','2026-02-29']];
  const order = (...sorts) => arrange([0,1,2,3],(i,c) => rows[i][c],{sorts,levels:[]},new Set()).map(r => r.index);
  assert.deepEqual(order({column:0,mode:'custom',custom:'Low, High'},{column:1}),[2,0,1,3]);
  assert.deepEqual(order({column:2,mode:'date',direction:'desc',empty:'first'}),[1,0,2,3]);
  assert.deepEqual(order({column:1,direction:'desc'}),[0,1,2,3]);
});

for (const live of [true,false]) test(`nested currency subtotals and collapse preserve source (live=${live})`, t => {
  const {root,table,clean,host,filter} = fixture(t,live);
  clean();
  ['$5','$8','$4'].forEach((value,i) => table.rows[i+1].cells[0].textContent = value);
  const stop = enhance(table,{}, {},{},host);
  function choose(label,value) {
    const input = root.querySelector(`select[aria-label="${label}"]`);
    input.value = value;
    input.onchange();
  }
  choose('Sort by','0');
  choose('Group by','2');
  choose('Subgroup by','1');
  choose('Subtotal','0');
  const find = name => [...table.querySelectorAll('.advanced-group')].find(b => b.textContent.includes(name));
  assert.match(find('West').textContent,/Total: \$12/);
  find('Paris').click();
  const hidden = () => [...table.querySelectorAll('[hidden],.advanced-hidden')];
  assert.deepEqual(hidden(),[table.rows[2]]);
  find('West').click();
  assert.equal(hidden().length,2);
  find('West').click();
  assert.deepEqual(hidden(),[table.rows[2]]);
  const search = root.querySelector('input[type=search]');
  search.value = 'Rome';
  search.oninput();
  assert.match(find('West').textContent,/Total: \$4/);
  stop();
  assert.equal(hidden().length,0);
  assert.equal(find('West'),undefined);
  assert.deepEqual([...table.rows].slice(1).map(r => r.cells[0].textContent),['$5','$8','$4']);
});

test('typed conditions use strict numbers, inclusive ranges and local calendar dates', () => {
  const engine = matcher([],false,new Date(2026,0,1,23));
  const check = (op,text,a,b) => engine.compile({op,column:'0',a,b})([{text}]);
  assert.ok(check('equal','02','2'));
  assert.ok(check('between','-1.5','-1.5','3'));
  assert.ok(!check('lt','','2'));
  assert.ok(!check('positive','32 kg'));
  assert.ok(check('negative','-0.01'));
  assert.ok(check('today','2026-01-01'));
  assert.ok(check('week','2025-12-29'));
  assert.ok(!check('week','2025-12-28'));
  assert.ok(!check('month','2025-01-01'));
  assert.ok(check('last','2025-12-03'));
  assert.ok(!check('last','2025-12-02'));
  assert.ok(!check('last','2026-01-02'));
  assert.ok(!check('before','2025-02-29','2026-01-01'));
  assert.ok(check('range','2025-12-31','2025-12-26','2025-12-31'));
  assert.ok(check('regex','Rome','^r.me$'));
  assert.ok(check('tag','Note #Work/project','work/project'));
  assert.ok(check('link','[[Target|Name]]','target'));
  assert.ok(check('checked','- [x] Done'));
  assert.ok(check('unchecked','[ ]'));
  assert.ok(check('color','==marked=='));
  assert.ok(check('color','[label]{bold,bg:#abc}'));
  assert.ok(!check('color','[label]{bold,italic}'));
  assert.ok(check('format','**bold**'));
});

for (const live of [false,true]) test(`advanced groups and searchable values restore all rows (live=${live})`, t => {
  const {root,table,clean} = fixture(t,live);
  const click = text => [...root.querySelectorAll('button')].find(b=>b.textContent===text).click();
  const change = (field,value) => { field.value=value; field.onchange(); };
  const visible = () => [...table.tBodies[0].rows].filter(r=>!r.hidden && !r.classList.contains('advanced-hidden')).map(r=>r.cells[0].textContent);
  const rule = () => [...root.querySelectorAll('fieldset > div')].at(-1);
  click('Add condition');
  change(rule().querySelector('select'),'1');
  change(rule().querySelectorAll('select')[1],'duplicate');
  assert.deepEqual(visible(),['Ali','Bea']);
  click('Add group');
  change(rule().querySelector('select'),'2');
  change(rule().querySelectorAll('select')[1],'values');
  const search = rule().querySelector('input[type=search]');
  search.value = 'wes';
  search.oninput();
  assert.equal(rule().querySelectorAll('.advanced-values input').length,1);
  rule().querySelector('.advanced-values input').click();
  assert.deepEqual(visible(),['Bea']);
  change(root.querySelector('fieldset').parentNode.querySelector('select'),'or');
  assert.equal(visible().length,3);
  root.querySelector('fieldset').parentNode.querySelector(':scope > label input').click();
  assert.equal(visible().length,0);
  const quick = root.querySelector('input[type=search]');
  quick.value = 'West';
  quick.oninput();
  assert.deepEqual(visible(),[]);
  change(root.querySelector('fieldset').parentNode.querySelector('select'),'and');
  assert.deepEqual(visible(),['Rome']);
  clean();
  assert.deepEqual(visible(),['Ali','Rome','Bea']);
});

function fixture(t, live = false, messages) {
  const { window } = new JSDOM();
  window.ResizeObserver = class { observe() {} disconnect() {} };
  t.after(() => window.close());
  const root = window.document.body;
  root.innerHTML = `<div class="${live ? 'cm-live-table-scroll' : ''}">
    <table><thead><tr><th>Name</th><th>City</th><th>Zone</th></tr></thead>
    <tbody><tr><td>Ali</td><td>Rome</td><td>East</td></tr>
    <tr><td>Rome</td><td>Paris</td><td>West</td></tr>
    <tr><td>Bea</td><td>Rome</td><td>West</td></tr></tbody></table></div>`;
  const table = root.querySelector('table');
  const host = live ? {
    toolbar:root, signal:new AbortController().signal,
    getViewSetting() {}, setViewSetting() {}, onChange() {},
    read: () => ({ rows: Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent)) }),
    setHiddenRows(indices) {
      Array.from(table.rows).forEach((row,i) => { row.hidden = indices.includes(i); });
    },
  } : undefined;
  const clean = enhance(table, {filters:new Map()}, {expanded:true}, messages, host);
  const [column,frozen,borders] = root.querySelectorAll('select');
  const input = root.querySelector('input');
  function filter(key, term) {
    column.value = key;
    column.onchange();
    input.value = term;
    input.oninput();
  }
  return {table,root,clean,filter,frozen,borders,host};
}

test('selection updates without edits, copies just the number and releases controls', async t => {
  const {root,table,host,clean} = fixture(t,true);
  clean();
  let change, copied;
  host.onChange = fn => { change = fn; };
  const rows = [['Qty','Product'],['10','0x10'],['20',''],['15','0']];
  const selection = [1,2,3].map(row => ({row,column:0}));
  host.read = () => ({rows,selection,revision:1});
  root.ownerDocument.defaultView.navigator.clipboard = {writeText(value) { copied = value; }};
  const dispose = enhance(table,{}, {}, {},host);
  const summary = root.querySelector('.advanced-selection');
  assert.match(summary.textContent,/3 cells selected/);
  assert.deepEqual([...summary.querySelectorAll('button')].map(b => b.textContent),['Sum: 45','Average: 15']);
  await summary.querySelector('button').onclick();
  assert.equal(copied,'45');
  selection.push({row:1,column:1},{row:2,column:1},{row:3,column:1});
  change();
  assert.match(summary.textContent,/Average: 11\.25/);
  selection.splice(0,3);
  selection.pop();
  change();
  assert.equal(summary.textContent,'2 cells selected');
  selection.pop();
  change();
  assert.ok(summary.hidden);
  dispose();
  assert.ok(!summary.isConnected);
});

test('saved layouts survive remount and restore every original node', t => {
  const {table,root,clean,host} = fixture(t,true);
  clean();
  const original = [...table.querySelectorAll('th,td')];
  const metadata = new Map();
  host.getViewSetting = key => metadata.get(key);
  host.setViewSetting = (key,value) => metadata.set(key,value);
  const mount = () => enhance(table,{}, {},{},host);
  const stop = mount();
  root.querySelector('.advanced-tabs input').value = 'West';
  root.querySelector('[aria-label="Save as new view"]').click();
  const search = root.querySelector('input[type=search]');
  search.value = 'West';
  search.oninput();
  const group = [...root.querySelectorAll('label')].find(l => l.textContent.startsWith('Group by')).querySelector('select');
  group.value = '2';
  group.onchange();
  root.querySelector('details details input').click();
  const tab = title => [...root.querySelectorAll('.advanced-tabs button')].find(b => b.textContent === title).click();
  tab('All items');
  assert.equal(table.querySelector('[hidden],.advanced-column-hidden'),null);
  tab('West');
  stop();
  const unload = mount();
  assert.equal(table.rows[1].hidden,true);
  assert.equal(table.rows[2].dataset.advancedGroup,'West');
  assert.equal(table.querySelectorAll('.advanced-column-hidden').length,4);
  unload();
  assert.equal(table.querySelector('[hidden],.advanced-column-hidden,[data-advanced-group]'),null);
  assert.ok([...table.querySelectorAll('th,td')].every((cell,i) => original[i] === cell));
});

test('typed editors commit portable values at the original revision and unload cleanly', t => {
  const {root,table,host,clean} = fixture(t,true);
  clean();
  root.ownerDocument.defaultView.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
  let match, open, removed = false;
  const edits = [];
  host.registerEditor = (test,edit) => {
    match = test;
    open = edit;
    return () => { removed = true; };
  };
  const read = host.read;
  host.read = () => ({...read(),revision:7});
  host.edit = (revision,changes) => { edits.push([revision,changes]); return true; };
  const unload = enhance(table,{}, {}, {},host);
  const cell = {row:1,column:0};
  const original = table.textContent;
  for (const [kind,value,expected] of [
    ['date','2028-02-29','2028-02-29'],['checkbox',true,'[x]'],['percentage','12.5','12.5%'],
    ['progress','70','70%'],['note','My note','[[My note]]'],['tags','one, #two','#one #two'],
    ['multi',true,'North, Ali'],['rating','4','4']
  ]) {
    const picker = root.querySelector('[aria-label="Column type"]');
    picker.value = kind;
    picker.onchange();
    if (kind === 'multi') {
      const choices = [...root.querySelectorAll('label')].find(l => l.textContent.startsWith('Options (')).querySelector('input');
      choices.value = 'North, South';
      choices.oninput();
    }
    assert.equal(match({row:0,column:0}),false);
    assert.equal(match(cell),true);
    open(cell);
    const input = root.querySelector('dialog input,dialog select');
    if (value === true) input.checked = true;
    else input.value = value;
    input.dispatchEvent(new root.ownerDocument.defaultView.Event('input',{bubbles:true}));
    root.querySelector('dialog button').click();
    assert.deepEqual(edits.pop(),[7,[{...cell,value:expected}]]);
  }
  open(cell);
  unload();
  assert.ok(removed);
  assert.equal(root.querySelector('dialog'),null);
  assert.equal(table.textContent,original);
  assert.equal(edits.length,0);
});

test('translated controls fall back to English for missing entries', async t => {
  const {default:es} = await import('./src/locales/es.json', {with:{type:'json'}});
  const {root} = fixture(t, false, {Table:es.Table});
  assert.match(root.querySelector('summary').textContent, /^Tabla/);
  assert.equal(root.querySelector('button').textContent,'Clear filters');
});

test('cleanup translates preview labels and validation errors without changing operation IDs', t => {
  const {root,table,host,clean} = fixture(t,true);
  clean();
  const rows = [['Name'],['A'],['A']];
  Object.assign(host,{
    read:() => ({rows,editable:true}), parseGrid() {}, replaceGrid() {}, decorate:() => () => {}
  });
  const stop = enhance(table,{}, {}, {Remove:'[remove]','Enter a value':'[required]'},host);
  const panel = root.querySelector('.advanced-cleanup');
  const preview = panel.querySelector('button');
  preview.click();
  assert.equal(panel.querySelector('mark').textContent,'[remove]');
  const operation = panel.querySelector('select');
  operation.value = 'fill';
  operation.onchange();
  preview.click();
  assert.equal(panel.querySelector('section').textContent,'[required]');
  stop();
});

test('column filters intersect without removing source rows and clear on disposal', t => {
  const {table,root,clean,filter} = fixture(t);
  filter('1','rome');
  filter('2','west');
  assert.equal(table.rows.length,4);
  assert.equal(table.querySelector('tbody tr:not(.advanced-hidden)').cells[0].textContent,'Bea');
  assert.equal(table.querySelectorAll('.advanced-hidden').length,2);
  root.querySelector('button').click();
  assert.equal(table.querySelectorAll('.advanced-hidden').length,0);
  filter('*','absent');
  clean();
  assert.equal(root.querySelector('details,.advanced-hidden'),null);
});

test('live filtering preserves original cells, pinned columns and edits on unload', t => {
  const {root,table,filter,frozen,borders,clean} = fixture(t,true);
  const original = table.rows[2].cells[1];
  original.innerHTML = '<a href="paris.md">Paris</a>';
  const link = original.firstChild;
  filter('*','Paris');
  assert.equal(root.querySelectorAll('table').length,1);
  assert.deepEqual(Array.from(table.rows, row => row.hidden), [false,true,false,true]);
  assert.equal(table.rows[2].cells[1].firstChild,link);
  link.textContent = 'Paris edited';
  table.rows[0].cells[0].getBoundingClientRect = () => ({width:82});
  frozen.value = '2';
  frozen.onchange();
  borders.value = 'Dashed';
  borders.onchange();
  assert.equal(table.dataset.advancedBorders,'Dashed');
  assert.equal(table.rows[2].cells[1].style.getPropertyValue('--advanced-offset'),'82px');
  clean();
  assert.equal(table.querySelectorAll('tr[hidden]').length,0);
  assert.equal(table.rows[2].cells[1].textContent,'Paris edited');
});

test('automatic formulas watch linked notes, handle denied reads and release subscriptions', async t => {
  const {formulaBar} = await import('./src/formulas.js');
  const dom = new JSDOM('<main></main>');
  t.after(() => dom.window.close());
  const root = dom.window.document.querySelector('main');
  const el = (parent,tag,text='') => {
    const child = parent.ownerDocument.createElement(tag);
    child.textContent = text;
    parent.append(child);
    return child;
  };
  let notify, denied = false, calls = 0;
  const paths = [];
  const live = {
    read: () => ({revision:1,rows:[['A'],['0']]}),
    formulas: () => ({lines:['@2$1=REF("Cost.md",1,"@2$1")'],functions:[]}),
    getViewSetting: () => true,
    pickCell: () => () => {},
    onChange: () => () => {},
    calculate: (_,lines,notes) => {
      calls++;
      return notes['Cost.md'] === 'updated';
    },
  };
  const notes = {
    watchIndex(listener) { notify = listener; return () => { notify = undefined; }; },
    async read(path) { paths.push(path); if (denied) throw Error(); return 'updated'; },
  };
  const stop = formulaBar(live,root,el,s => s,notes);
  const tick = () => new Promise(resolve => setTimeout(resolve,320));
  await tick();
  notify({documents:[{path:'Other.md',source:'unrelated'}]});
  await tick();
  assert.equal(calls,1);
  denied = true;
  notify({documents:[{path:'Cost.md',source:'updated'}]});
  await tick();
  assert.equal(root.querySelector('output').textContent,'#REF!');
  assert.deepEqual(paths,['Cost.md','Cost.md']);
  assert.equal(calls,1);
  stop();
  assert.equal(notify,undefined);
});

import {plan} from './src/cleanup.js';

test('column transformations append data and preserve the source', () => {
  const rows = [['Name','ID'],['A,B','X123'],['C','Y']];
  const run = (op,opts) => plan(rows,{op,...opts}).result.slice(1).map(r => r.slice(2));
  assert.deepEqual(run('split',{separator:','}),[['A','B'],['C','']]);
  assert.deepEqual(run('combine',{columns:[0,1],separator:' / '}),[['A,B / X123'],['C / Y']]);
  assert.deepEqual(run('extract',{c:1,value:'X(\\d+)'}),[['123'],['']]);
  assert.throws(() => run('extract',{value:'['}));
  assert.throws(() => run('split',{separator:''}));
  assert.deepEqual(rows[1],['A,B','X123']);
});

test('cleanup normalizes unambiguous formats and reports exceptions', () => {
  const run = (op,values,opts) => plan([['A'],...values.map(v => [v])],{op,...opts});
  const values = (...args) => run(...args).result.slice(1).flat();
  assert.deepEqual(values('dates',['29/2/2024','31/2/2025','2026.1.2'],{order:'dmy'}),['2024-02-29','31/2/2025','2026-01-02']);
  assert.deepEqual(values('numbers',['-1.234,50','1.23','9007199254740993'],{order:'comma'}),['-1234.5','1.23','9007199254740993']);
  assert.deepEqual(values('replace',['ABA'],{value:'A',replacement:'$&'}),['$&B$&']);
  assert.deepEqual(values('fill',['','Z'],{value:'A'}),['A','Z']);
  for (const [op,input] of [['required',['','A']],['number',['a','0']],['date',['2023-02-29','2024-02-29']],['regex',['z','A']]]) {
    const check = run(op,input,{value:'^A$'});
    assert.equal(check.writable,false);
    assert.deepEqual(check.changes.map(x => x.row),[1]);
  }
  assert.equal(run('inconsistent',['New York','new  york','Rome']).changes.length,2);
});

test('sequences handle leap days, signed steps and existing values', () => {
  const run = (op,opts,values = ['','','']) => plan([['A'],...values.map(v => [v])],{op,...opts}).result.slice(1).flat();
  assert.deepEqual(run('ids',{value:'X',start:'8',step:'-2'}),['X8','X6','X4']);
  assert.deepEqual(run('sequence',{start:'2024-02-28'}),['2024-02-28','2024-02-29','2024-03-01']);
  assert.deepEqual(run('auto',{},['P01','P03','','keep','']),['P01','P03','P05','keep','P09']);
  assert.deepEqual(run('auto',{},['1.2','1.4','']),['1.2','1.4','1.6']);
  assert.deepEqual(run('auto',{},['P001','P000','  ',' keep ']),['P001','P000','P-001',' keep ']);
  assert.equal(run('auto',{},['-9007199254740993','-9007199254740992','']).at(-1),'-9007199254740991');
  assert.throws(() => run('auto',{},['1e308','-1e308','']));
  assert.throws(() => run('auto',{},['a','b','']));
});

test('keyed comparison reports both sides, joins preserve unmatched rows', () => {
  const rows = [['ID','Name'],['1','A'],['2','B'],['3','C']];
  const other = [['Name','ID'],['B','2'],['D','1'],['E','4']];
  const run = op => plan(rows,{op,other,key:1});
  assert.deepEqual(run('compare').changes.map(x => x.status),['Different','Only here','Only in pasted table']);
  assert.deepEqual(run('join').result.map(row => row.at(-1)),['Name','D','B','']);
  other.push(['A','1']);
  assert.throws(() => run('join'));
  other.pop();
  other.push(['A','   ']);
  assert.throws(() => run('join'));
});

test('duplicate preview marks later copies, submits once and clears on unload', t => {
  const {host,table,root,clean} = fixture(t,true);
  clean();
  const rows = host.read().rows;
  rows[3] = rows[1].slice();
  let submitted;
  Object.assign(host,{
    read:() => ({rows,revision:3,editable:true}), parseGrid() {},
    decorate({row,column},name) {
      const cell = table.rows[row].cells[column];
      cell.classList.add(name);
      return () => cell.classList.remove(name);
    },
    replaceGrid(...args) { submitted = args; return false; }
  });
  const dispose = enhance(table,{}, {}, {},host);
  const [preview,apply] = root.querySelectorAll('.advanced-cleanup button');
  preview.click();
  assert.equal(submitted,undefined);
  assert.equal(table.rows[3].querySelectorAll('.advanced-review').length,3);
  apply.click();
  assert.deepEqual(submitted,[3,rows.slice(0,3)]);
  assert.equal(apply.disabled,true);
  assert.equal(table.querySelector('.advanced-review'),null);
  preview.click();
  dispose();
  assert.equal(table.querySelector('.advanced-review'),null);
});

for (const live of [true,false]) test('presentation follows visible rows and releases all styles (live='+live+')', t => {
  const {root,table,clean,filter,frozen} = fixture(t,live);
  const original = Array.from(table.rows);
  const input = label => root.querySelector('[aria-label="'+label+'"]');
  const set = (label,value) => {
    const field = input(label);
    field.value = value;
    field.onchange();
  };
  table.tHead.getBoundingClientRect = () => ({height:31});
  table.rows[1].getBoundingClientRect = () => ({height:42});
  table.rows[0].cells[0].getBoundingClientRect = () => ({width:120});
  frozen.value = '2';
  frozen.onchange();
  input('Pin header').click();
  set('Pinned data rows','2');
  set('Default row height (px)','35');
  set('Border color','#aa7700');
  set('Thickness (px)','3');
  set('Density','comfortable');
  set('Print layout','plain');
  set('Table style','ledger');
  input('Zebra stripes').click();
  input('Total row').click();
  input('Summary row').click();
  assert.equal(table.rows[2].style.getPropertyValue('--advanced-top'),'73px');
  assert.equal(table.rows[2].cells[1].style.getPropertyValue('--advanced-offset'),'120px');
  assert.equal(table.dataset.advancedDensity,'comfortable');
  assert.equal(table.dataset.advancedBorders,'Grid');
  assert.equal(table.style.getPropertyValue('--advanced-color'),'#aa7700');
  assert.equal(table.style.getPropertyValue('--advanced-stroke'),'3px');
  assert.equal(table.parentElement.dataset.advancedPrint,'plain');
  assert.ok(table.rows[2].classList.contains('advanced-stripe'));
  filter('1','Rome');
  assert.ok(table.rows[3].classList.contains('advanced-stripe'));
  assert.equal(table.rows[2].style.getPropertyValue('--advanced-top'),'');
  assert.equal(table.rows[3].style.getPropertyValue('--advanced-top'),'73px');
  assert.equal(root.querySelector('.advanced-footer > div:last-child span').textContent,'# 2');
  Array.from(root.querySelectorAll('button')).find(n => n.textContent === 'Presentation mode').click();
  assert.ok(root.querySelector('.advanced-presenting'));
  root.ownerDocument.dispatchEvent(new root.ownerDocument.defaultView.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(root.querySelector('.advanced-presenting'),null);
  clean();
  assert.equal(root.querySelector('.advanced-scroll,.advanced-footer,.advanced-stripe,[style*="--advanced-"]'),null);
  assert.deepEqual(Array.from(table.rows),original);
  assert.equal(table.isConnected,true);
});

test('temporary column moves never replace the saved order', t => {
  const {root,table,host,clean} = fixture(t,true);
  clean();
  let saved;
  host.setViewSetting = (_,raw) => { saved = JSON.parse(raw); };
  const stop = enhance(table,{}, {},{},host);
  const toggle = Array.from(root.querySelectorAll('label')).find(n => n.textContent === 'Temporary column order').querySelector('input');
  const rank = () => table.rows[0].cells[0].style.getPropertyValue('--advanced-rank');
  toggle.click();
  root.querySelector('[title="Move right"]').click();
  assert.equal(rank(),'1');
  assert.deepEqual(saved.views[0].order,[0,1,2]);
  toggle.click();
  assert.equal(rank(),'');
  stop();
});

test('presentation settings persist per view including source row overrides', t => {
  const {root,table,host,clean} = fixture(t,true);
  clean();
  let saved;
  host.getViewSetting = key => key === 'views' ? saved : undefined;
  host.setViewSetting = (_,value) => { saved = value; };
  const mount = () => enhance(table,{}, {},{},host);
  const stop = mount();
  root.querySelector('.advanced-tabs input').value = 'Report';
  root.querySelector('[aria-label="Save as new view"]').click();
  root.querySelector('[aria-label="Pin header"]').click();
  root.querySelector('[aria-label="Summary row"]').click();
  const field = name => Array.from(root.querySelectorAll('label')).find(n => n.textContent === name).querySelector('input');
  field('Source row').value = '3';
  field('Source row').onchange();
  field('Row height (px)').value = '72';
  field('Row height (px)').onchange();
  stop();
  const unload = mount();
  assert.equal(table.rows[2].style.getPropertyValue('--advanced-height'),'72px');
  assert.equal(table.tHead.style.getPropertyValue('--advanced-top'),'0px');
  assert.equal(root.querySelectorAll('.advanced-footer > div').length,1);
  root.querySelector('.advanced-tabs button').click();
  assert.equal(table.rows[2].style.getPropertyValue('--advanced-height'),'');
  assert.equal(table.tHead.style.getPropertyValue('--advanced-top'),'');
  assert.equal(root.querySelectorAll('.advanced-footer > div').length,0);
  unload();
});

import {statistics,pivot} from './src/analysis.js';

test('analysis distinguishes blanks, zeros and text and aggregates sparse pivots', () => {
  const s = statistics(['','0','-2','4','4','text']);
  assert.deepEqual([s.missing,s.unique,s.sum,s.median,s.min,s.max],[1,4,6,2,-2,4]);
  assert.deepEqual(s.running,[NaN,0,-2,2,6,6]);
  const rows = [['A','2','East'],['A','4','East'],['A','','East'],['B','0','West']];
  for (const [op,expected] of [['avg',3],['sum',6],['count',3]]) {
    const {groups,aggregate} = pivot(rows,0,1,2,op);
    assert.equal(aggregate(groups.get('A').get('East')),expected);
    assert.equal(aggregate(groups.get('B').get('East')),op==='count'?0:NaN);
  }
});

test('analysis uses the selected text column and skips unselected coordinates', t => {
  const {table,root,host,clean} = fixture(t,true);
  clean();
  const rows = host.read().rows;
  const selection = [{row:1,column:1},{row:2,column:1}];
  host.read = () => ({rows,selection});
  const stop = enhance(table,{}, {},{},host);
  const capture = [...root.querySelectorAll('button')].find(b => b.textContent==='Analyze selection');
  const panel = root.querySelector('.advanced-analysis');
  capture.click();
  assert.equal(panel.querySelectorAll('select')[1].value,'1');
  assert.match(panel.textContent,/Rows2Missing0Unique values2/);
  selection.push({row:3,column:0});
  capture.click();
  assert.match(panel.textContent,/Rows2Missing0Unique values2/);
  stop();
});

for (const live of [false,true]) test('analysis follows filters and selected coordinates live='+live, t => {
  const {table,root,host,clean} = fixture(t,live);
  clean();
  [10,20,30].forEach((n,i) => table.rows[i+1].cells[2].textContent = n);
  if (host) {
    const rows = host.read().rows;
    host.read = () => ({rows,selection:[1,3].map(row => ({row,column:2}))});
  }
  const stop = enhance(table,{}, {},{},host);
  const panel = root.querySelector('.advanced-analysis');
  panel.open = true;
  panel.ontoggle();
  const mode = value => {
    const input = panel.querySelector('select');
    input.value = value;
    input.onchange();
  };
  assert.match(panel.textContent,/Sum60/);
  assert.match(panel.textContent,/Trend ↑ 20/);
  mode('frequency');
  assert.match(panel.textContent,/33.33%/);
  mode('running');
  assert.equal(panel.querySelector('tbody').lastChild.lastChild.textContent,'60');
  mode('pivot');
  assert.equal(panel.querySelectorAll('tbody tr').length,3);
  if (live) [...root.querySelectorAll('button')].find(b => b.textContent==='Analyze selection').click();
  else {
    const input = root.querySelector('input[type=search]');
    const city = root.querySelector('select');
    city.value = '1';
    city.onchange();
    input.value = 'Rome';
    input.oninput();
  }
  for (const chart of ['bar','line','scatter']) {
    mode(chart);
    if (!live && chart==='scatter') {
      const axis = panel.querySelectorAll('select')[1];
      axis.value = '2';
      axis.onchange();
    }
    assert.equal(panel.querySelectorAll('svg title').length,2);
  }
  mode('stats');
  assert.ok(panel.textContent.includes('Sum40'));
  stop();
  assert.equal(root.querySelectorAll('table').length,1);
  assert.equal(table.rows.length,4);
});
