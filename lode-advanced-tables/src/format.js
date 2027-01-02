import {number} from './filters.js';

// Row-relative predicates only. References use source letters, even after reordering.
export function predicate(source, count) {
  const match = /^=?\s*([a-z]+)\s*(<=|>=|<>|!=|=|<|>)\s*([a-z]+|[+-]?(?:\d+\.?\d*|\.\d+)|"[^"]*")$/i.exec(source.trim());
  if (!match) return;
  const column = s => [...s.toUpperCase()].reduce((n,c) => n*26+c.charCodeAt(0)-64,0)-1;
  const [,left,op,right] = match;
  const a = column(left);
  const b = /^[a-z]/i.test(right) ? column(right) : null;
  if (a >= count || b >= count) return;
  return row => {
    const x = row[a]?.text.trim() ?? '';
    const y = b !== null ? row[b]?.text.trim() ?? '' : right;
    const quoted = b === null && right.startsWith('"');
    const numeric = !quoted && Number.isFinite(number(y));
    const l = numeric ? number(x) : x;
    const r = numeric ? number(y) : quoted ? right.slice(1,-1) : y;
    if (op === '=') return l === r;
    if (op === '!=' || op === '<>') return l !== r;
    if (!numeric) return false;
    return op === '<' ? l < r : op === '>' ? l > r : op === '<=' ? l <= r : l >= r;
  };
}

const inputs = ['contains','equals','lt','gt','equal','formula'];
export function formatControls(root,state,columns,{el,t,button,select,refresh}) {
  const rules = state.formats ??= [];
  const panel = el(root,'details');
  el(panel,'summary',t('Conditional formatting'));
  const list = el(panel,'div');
  const choices = [
    ['all',t('All cells')],['header',t('Header')],['stripe',t('Alternating rows')],
    ['contains',t('Contains')],['equals',t('Equals')],['lt','<'],['equal','='],['gt','>'],
    ['duplicate',t('Duplicate values')],['empty',t('Is empty')],['overdue',t('Overdue')],
    ['min',t('Minimum')],['max',t('Maximum')],['scale',t('Color scale')],
    ['bar',t('Data bars')],['formula',t('Formula')]
  ];
  function draw() {
    list.replaceChildren();
    rules.forEach((rule,i) => {
      const line = el(list,'div');
      const {op} = rule;
      select(line,t('Condition'),choices,op,v => { rule.op = v; rule.a = ''; draw(); });
      const global = ['header','stripe','all'].includes(op);
      const chart = op === 'scale' || op === 'bar';
      if (rule.column === '*' && !global) rule.column = '0';
      select(line,t('Column'),global ? [['*',t('All columns')],...columns] : columns,rule.column,v => rule.column = v);
      if (inputs.includes(op)) {
        const field = el(el(line,'label',t('Value')),'input');
        field.value = rule.a ?? '';
        if (op === 'formula') field.placeholder = '=B < 10';
        function validate() {
          field.setAttribute('aria-invalid',String(op === 'formula' && !predicate(field.value,columns.length)));
        }
        validate();
        field.oninput = () => { rule.a = field.value; validate(); refresh(); };
      }
      function toggle(key,title) {
        const label = el(line,'label');
        const check = el(label,'input');
        check.type = 'checkbox';
        check.checked = !!rule[key];
        el(label,'span',title);
        check.onchange = () => { rule[key] = check.checked; draw(); refresh(); };
      }
      function color(key,title) {
        const input = el(el(line,'label',title),'input');
        input.type = 'color';
        input.value = rule[key];
        input.oninput = () => { rule[key] = input.value; refresh(); };
      }
      if (!global && !chart) toggle('row',t('Entire row'));
      if (op === 'scale') color('low',t('Minimum'));
      if (!chart) toggle('fill',t('Background color'));
      if (chart || rule.fill) color('bg',op === 'scale' ? t('Maximum') : t('Background color'));
      toggle('ink',t('Text color'));
      if (rule.ink) color('fg',t('Text color'));
      button(line,t('Remove rule'),() => { rules.splice(i,1); draw(); refresh(); });
    });
  }
  button(panel,t('Add rule'),() => {
    rules.push({op:'contains',column:'0',fill:true,bg:'#ffcc80',low:'#dbeafe',fg:'#172554'});
    draw();
    refresh();
  });
  draw();
}

export function format(rules,rows,order,elements,visible,engine,live,undo) {
  const styles = new Map();
  for (const rule of rules) {
    const {op,column,a,bg} = rule;
    if (inputs.includes(op) && !a) continue;
    const chart = op === 'scale' || op === 'bar';
    const whole = rule.row && !chart && !['all','stripe','header'].includes(op);
    const targets = column === '*' || whole ? visible : [+column];
    let min = Infinity, max = -Infinity;
    const value = i => number(rows[i][column]?.text.trim() ?? '');
    if (chart || op === 'min' || op === 'max') {
      for (const i of order) {
        const n = value(i);
        if (Number.isFinite(n)) { min = Math.min(min,n); max = Math.max(max,n); }
      }
    }
    const test = op === 'formula' ? predicate(a,elements[0].cells.length) : engine.compile(rule);
    const indices = op === 'header' ? [-1] : order;
    indices.forEach((i,rank) => {
      let fill = rule.fill ? bg : null, bar;
      if (chart || op === 'min' || op === 'max') {
        const n = value(i);
        if (!Number.isFinite(n)) return;
        if (op === 'min' && n !== min || op === 'max' && n !== max) return;
        if (op === 'scale') {
          const ratio = min === max ? .5 : (n-min)/(max-min);
          const channels = [1,3,5].map(k => {
            const channel = hex => parseInt(hex.slice(k,k+2),16);
            return Math.round(channel(rule.low)*(1-ratio)+channel(bg)*ratio);
          });
          fill = `rgb(${channels.join(',')})`;
        } else if (op === 'bar') {
          fill = null;
          const start = Math.min(0,min), span = Math.max(0,max)-start || 1;
          const from = (Math.min(0,n)-start)*100/span, to = (Math.max(0,n)-start)*100/span;
          bar = `linear-gradient(to right, transparent ${from}%, ${bg}99 ${from}% ${to}%, transparent ${to}%)`;
        }
      } else if (op === 'stripe') {
        if (rank%2 === 0) return;
      } else if (op !== 'header' && op !== 'all' && !test?.(rows[i])) return;
      for (const id of targets) {
        const cell = elements[i+1]?.cells[id];
        if (!cell) continue;
        if (!styles.has(cell)) styles.set(cell,{row:i+1,column:id,props:{}});
        const {props} = styles.get(cell);
        if (fill) props.fill = fill;
        if (bar) props.bar = bar;
        if (rule.ink) props.ink = rule.fg;
      }
    });
  }
  for (const [cell,{row,column,props}] of styles) {
    for (const [key,value] of Object.entries(props)) {
      const cls = `advanced-${key}`;
      if (live?.decorate) undo.push(live.decorate({row,column},cls));
      else cell.classList.add(cls);
      cell.style.setProperty(`--${cls}`,value);
      undo.push(() => {
        cell.style.removeProperty(`--${cls}`);
        if (!live?.decorate) cell.classList.remove(cls);
      });
    }
  }
}
