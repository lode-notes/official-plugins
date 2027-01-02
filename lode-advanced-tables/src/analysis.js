import {drawChart, numericTableValue} from '../../lode-offline-charts/src/plot.ts';

const fmt = n => Number.isFinite(n) ? String(+n.toPrecision(12)) : '—';

export function statistics(values) {
  const frequencies = new Map(), numbers = [], running = [];
  let sum = 0;
  for (const value of values) {
    frequencies.set(value,(frequencies.get(value) ?? 0)+1);
    const n = numericTableValue(value);
    if (Number.isFinite(n)) {
      numbers.push(n);
      sum += n;
    }
    running.push(numbers.length ? sum : NaN);
  }
  const sorted = numbers.slice().sort((a,b) => a-b);
  const mid = Math.floor(sorted.length/2);
  const median = sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
  const missing = frequencies.get('') ?? 0;
  return {frequencies,numbers,running,missing,unique:frequencies.size-Number(missing>0),
    sum:numbers.length ? sum : NaN,median,min:sorted[0],max:sorted.at(-1)};
}

export function pivot(rows,x,y,z,operation) {
  const groups = new Map(), columns = new Set();
  for (const row of rows) {
    const key = row[x], column = row[z];
    columns.add(column);
    if (!groups.has(key)) groups.set(key,new Map());
    const group = groups.get(key);
    if (!group.has(column)) group.set(column,{count:0,sum:0,n:0});
    const cell = group.get(column);
    cell.count++;
    const value = numericTableValue(row[y]);
    if (Number.isFinite(value)) { cell.sum += value; cell.n++; }
  }
  function aggregate(cell) {
    if (operation === 'count') return cell?.count ?? 0;
    return cell?.n ? operation === 'sum' ? cell.sum : cell.sum/cell.n : NaN;
  }
  return {columns:[...columns],groups,aggregate};
}

export function analysisPanel(controls,el,t,layout,live) {
  const panel = el(controls,'details');
  panel.className = 'advanced-analysis';
  el(panel,'summary',t('Analysis'));
  const fields = el(panel,'section'), output = el(panel,'section');
  let data, selected, x, y, z, mode = 'stats', operation = 'count';
  const capture = live && el(live.toolbar,'button',t('Analyze selection'));
  if (capture) {
    capture.type = 'button';
    capture.onmousedown = e => e.preventDefault();
    capture.onclick = () => {
      selected = new Map();
      for (const {row,column} of live.read().selection ?? []) {
        if (!row) continue;
        if (!selected.has(row)) selected.set(row,new Set());
        selected.get(row).add(column);
      }
      x = y = z = undefined;
      controls.open = panel.open = true;
      render();
    };
  }
  function render() {
    if (!panel.open || !data) return;
    fields.replaceChildren();
    output.replaceChildren();
    const {rows,headers} = data;
    if (selected) {
      const clear = el(fields,'button',t('Use visible rows'));
      clear.type = 'button';
      clear.onclick = () => { selected = null; render(); };
    }
    const chosen = new Set();
    if (selected) for (const set of selected.values()) for (const id of set) chosen.add(id);
    const ids = layout.visible().filter(i => !selected || chosen.has(i));
    let indices = layout.display.filter(i => !selected || selected.has(i+1));
    if (!ids.length || !indices.length) {
      el(output,'p',t('No visible data'));
      return;
    }
    let values = indices.map(i => {
      const row = [];
      for (const id of ids) row[id] = selected && !selected.get(i+1).has(id) ? '' : rows[i][id]?.text.trim() ?? '';
      return row;
    });
    const name = i => headers[i] || String(i+1);
    const choices = ids.map(i => [i,(i+1)+' · '+name(i)]);
    function choose(label,options,current,change) {
      const select = el(el(fields,'label',label),'select');
      for (const [key,title] of options) el(select,'option',title).value = key;
      select.value = current;
      select.onchange = () => { change(select.value); render(); };
    }
    if (!ids.includes(x) && x !== -1) x = ids.length === 1 ? -1 : ids[0];
    if (mode==='pivot' && x===-1) x = ids[0];
    if (!ids.includes(y)) y = [...ids.slice(1),ids[0]].find(i =>
      values.some(row => Number.isFinite(numericTableValue(row[i])))) ?? ids[1] ?? ids[0];
    if (!ids.includes(z)) z = ids.find(i => i !== x && i !== y) ?? ids[1] ?? ids[0];
    choose(t('Analysis'),[['stats',t('Column statistics')],['frequency',t('Frequency distribution')],
      ['running',t('Running totals')],['pivot',t('Pivot table')],['bar',t('Bar chart')],
      ['line',t('Line chart')],['scatter',t('Scatter chart')]],mode,v => mode=v);
    const chart = ['bar','line','scatter'].includes(mode);
    if (chart || mode==='pivot') choose(chart?t('X'):t('Rows'),chart ? [[-1,t('Row')],...choices] : choices,x,v => x=+v);
    if (mode==='pivot') {
      choose(t('Columns'),choices,z,v => z=+v);
      choose(t('Calculation'),[['count',t('Count')],['sum',t('Sum')],['avg',t('Average')]],operation,v => operation=v);
    }
    if (mode!=='pivot' || operation!=='count') choose(chart?t('Y'):t('Column'),choices,y,v => y=+v);
    // A gap in a nonrectangular selection isn't a selected blank cell.
    if (selected) {
      const required = mode === 'pivot' ? (operation === 'count' ? [x,z] : [x,z,y])
        : chart && x !== -1 ? [x,y] : [y];
      const included = indices.map(i => required.every(id => selected.get(i+1).has(id)));
      indices = indices.filter((_,i) => included[i]);
      values = values.filter((_,i) => included[i]);
      if (!indices.length) {
        el(output,'p',t('No visible data'));
        return;
      }
    }
    if (chart) {
      const columns = headers.map((_,i) => ({name:name(i),occurrence:i+1}));
      if (x===-1) {
        columns.push({name:t('Row'),occurrence:0});
        values.forEach((row,i) => row[headers.length] = String(indices[i]+2));
      }
      output.append(drawChart({type:mode,x:x===-1 ? columns.at(-1) : columns[x],y:columns[y]},{columns,rows:values},output.ownerDocument,t));
      return;
    }
    function grid(head,body) {
      const table = el(output,'table');
      const line = (parent,cells,tag) => {
        const tr = el(parent,'tr');
        for (const value of cells) el(tr,tag,value || t('(Blank)'));
      };
      line(el(table,'thead'),head,'th');
      const tbody = el(table,'tbody');
      for (const row of body) line(tbody,row,'td');
    }
    if (mode==='pivot') {
      const {columns,groups,aggregate} = pivot(values,x,y,z,operation);
      if (columns.length*groups.size>20000) {
        el(output,'p',t('Filter rows to reduce the pivot table size.'));
        return;
      }
      grid([name(x),...columns],Array.from(groups,([key,group]) =>
        [key,...columns.map(col => fmt(aggregate(group.get(col))))]));
      return;
    }
    const series = values.map(row => row[y]);
    const {frequencies,numbers,running,missing,unique,sum,median,min,max} = statistics(series);
    if (mode==='frequency') {
      grid([name(y),t('Count'),'%'],Array.from(frequencies,([key,n]) => [key,String(n),(100*n/series.length).toFixed(2)+'%']));
    } else if (mode==='running') {
      grid([t('Row'),name(y),t('Running total')],series.map((v,i) => [String(indices[i]+2),v,fmt(running[i])]));
    } else {
      const delta = numbers.length>1 ? numbers.at(-1)-numbers[0] : NaN;
      const stats = el(output,'dl');
      for (const [label,n] of [[t('Rows'),series.length],[t('Missing'),missing],[t('Unique values'),unique],
        [t('Numbers'),numbers.length],[t('Sum'),sum],[t('Average'),sum/numbers.length],
        [t('Median'),median],[t('Minimum'),min],[t('Maximum'),max]]) {
        const item = el(stats,'div');
        el(item,'dt',label);
        el(item,'dd',fmt(n));
      }
      if (numbers.length>1) {
        el(output,'strong',t('Trend')+' '+(delta>0?'↑':delta<0?'↓':'→')+' '+fmt(delta));
        const spark = el(output,'span');
        spark.className = 'advanced-spark';
        const bars = '▁▂▃▄▅▆▇█';
        const length = Math.min(60,numbers.length);
        spark.textContent = Array.from({length},(_,i) => {
          const n = numbers[Math.round(i*(numbers.length-1)/(length-1))];
          return bars[max===min ? 3 : Math.round(7*((n-min)/(max-min)))];
        }).join('');
      }
    }
  }
  panel.ontoggle = () => {
    if (panel.open) render();
    else {
      fields.replaceChildren();
      output.replaceChildren();
    }
  };
  return {
    update(rows,headers,selection) { data = {rows,headers}; this.selection(selection); render(); },
    selection(cells) { if (capture) capture.hidden = !cells?.some(cell => cell.row>0); },
    dispose() { capture?.remove(); panel.ontoggle = null; }
  };
}
