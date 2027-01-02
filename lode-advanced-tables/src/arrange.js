import {date,number} from './filters.js';

const natural = new Intl.Collator(undefined,{numeric:true});
function amount(value) {
  return number(value.replace(/^\p{Sc}\s*/u,''));
}

function comparator(rule,text) {
  const custom = new Map((rule.custom ?? '').split(',').map((v,i) => [v.trim(),i]));
  const read = rule.mode === 'date' ? date : amount;
  const direction = rule.direction === 'desc' ? -1 : 1;
  return (a,b) => {
    const x = text(a,rule.column), y = text(b,rule.column);
    if (x === y) return 0;
    if (!x || !y) return (!x ? 1 : -1) * (rule.empty === 'first' ? -1 : 1);
    if (rule.mode === 'custom') {
      if (custom.has(x) !== custom.has(y)) return custom.has(x) ? -1 : 1;
      if (custom.has(x)) return direction * (custom.get(x)-custom.get(y));
    }
    const l = read(x), r = read(y);
    if (Number.isFinite(l) !== Number.isFinite(r)) return Number.isFinite(l) ? -1 : 1;
    return direction * (Number.isFinite(l) ? l-r : natural.compare(x,y));
  };
}

function subtotal(indices,column,text) {
  let sum = 0, unit;
  for (const i of indices) {
    const value = text(i,column);
    const n = amount(value);
    if (!Number.isFinite(n)) continue;
    const symbol = value.match(/^\p{Sc}/u)?.[0] ?? '';
    if (unit !== undefined && symbol !== unit) return '—';
    unit = symbol;
    sum += n;
  }
  return unit === undefined ? '—' : unit + Number(sum.toPrecision(15));
}

// Emit display order only. Source indices stay valid for edits and formula references.
export function arrange(indices,text,state,hidden) {
  const rules = state.sorts.map(rule => comparator(rule,text));
  if (rules.length) indices.sort((a,b) => {
    for (const compare of rules) {
      const diff = compare(a,b);
      if (diff) return diff;
    }
    return 0;
  });
  const collapsed = new Set(state.collapsed);
  const output = [];
  function visit(items,path) {
    const depth = path.length, column = state.levels[depth];
    if (column === undefined) {
      for (const index of items) output.push({index});
      return;
    }
    const buckets = new Map();
    for (const i of items) {
      const value = text(i,column);
      if (!buckets.has(value)) buckets.set(value,[]);
      buckets.get(value).push(i);
    }
    const entries = [...buckets];
    const rule = rules[state.sorts.findIndex(rule => rule.column === column)];
    entries.sort(([a,left],[b,right]) => rule ? rule(left[0],right[0]) : natural.compare(a,b));
    for (const [label,children] of entries) {
      const next = [...path,[column,label]];
      const key = JSON.stringify(next);
      const total = state.subtotal === '' ? null : subtotal(children,state.subtotal,text);
      output.push({key,label,depth,total,closed:collapsed.has(key),first:children[0]});
      if (collapsed.has(key)) for (const i of children) hidden.add(i+1);
      else visit(children,next);
    }
  }
  visit(indices,[]);
  return output;
}
