import {date, number} from './filters.js';

const day = 86400000;
function iso(time,t) {
  if (!Number.isFinite(time) || time < -62167219200000 || time > 253402300799999) throw Error(t('Invalid date'));
  return new Date(time).toISOString().slice(0,10);
}

function normalizeDate(value, order) {
  const parts = value.split(/[-/.]/);
  if (parts.length !== 3 || !parts.every(part => /^\d+$/.test(part))) return;
  let [year,month,d] = parts;
  if (year.length !== 4) [month,d,year] = order === 'dmy' ? [month,year,d] : parts;
  const result = [year,month.padStart(2,'0'),d.padStart(2,'0')].join('-');
  if (Number.isFinite(date(result))) return result;
}

function normalizeNumber(value, comma) {
  const raw = comma ? value.replace(/[.,]/g, c => c === ',' ? '.' : ',') : value;
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?$/.test(raw) || !/\d/.test(raw)) return;
  const [whole,fraction] = raw.replace(/[+,]/g,'').split('.');
  const decimals = fraction?.replace(/0+$/,'');
  const result = (whole.replace(/^-/, '').replace(/^0+/,'') || '0') + (decimals ? '.'+decimals : '');
  return whole.startsWith('-') && result !== '0' ? '-'+result : result;
}

function pattern(a,b,t) {
  if (a && b) {
    if (a === b) return () => a;
    if (Number.isFinite(date(a)) && Number.isFinite(date(b))) return i => iso(date(a)+i*(date(b)-date(a)),t);
    const x = a.match(/^(.*?)(\d+)$/), y = b.match(/^(.*?)(\d+)$/);
    if (x && y && x[1] === y[1] && (!x[1] || !Number.isFinite(number(a)))) {
      const width = /^0/.test(x[2]) ? x[2].length : 0;
      const first = BigInt(x[2]), delta = BigInt(y[2])-first;
      return i => {
        const n = first+BigInt(i)*delta;
        return x[1]+(n < 0n ? '-' : '')+String(n < 0n ? -n : n).padStart(width,'0');
      };
    }
    if (/^[+-]?\d+$/.test(a) && /^[+-]?\d+$/.test(b)) {
      const first = BigInt(a), delta = BigInt(b)-first;
      return i => String(first+BigInt(i)*delta);
    }
    if (Number.isFinite(number(a)) && Number.isFinite(number(b))) return i => {
      const n = +a+i*(b-a);
      if (!Number.isFinite(n)) throw Error(t('Start with two numbers, dates or matching numbered labels'));
      return String(+n.toPrecision(14));
    };
  }
  throw Error(t('Start with two numbers, dates or matching numbered labels'));
}

function indexBy(rows,c,t) {
  const index = new Map();
  for (const row of rows) {
    if (!row[c]?.trim() || index.has(row[c])) throw Error(t('Matching keys must be unique and nonempty'));
    index.set(row[c],row);
  }
  return index;
}

export function plan(rows, o, t = text => text) {
  const {op,c=0,other,key=0,value='',separator='',columns=[],step='1',start='1'} = o;
  if (rows.length < 2) throw Error(t('Add data rows first'));
  const [header,...body] = rows;
  const result = [header.slice()];
  const changes = [];
  const seen = new Set();
  let extra, transform, issue, right;
  if (op === 'split') {
    if (!separator) throw Error(t('Enter a delimiter'));
    const width = body.reduce((n,row) => Math.max(n,row[c].split(separator).length),1);
    if (width > 256) throw Error(t('Too many columns'));
    if (width === 1) throw Error(t('Delimiter not found'));
    extra = Array.from({length:width},(_,i) => header[c]+' '+(i+1));
    transform = v => v.split(separator);
  } else if (op === 'combine') {
    if (columns.length < 2) throw Error(t('Select at least two columns'));
    extra = [columns.map(i => header[i]).join(' + ')];
    transform = (_,row) => [columns.map(i => row[i]).join(separator)];
  } else if (op === 'extract' || op === 'regex') {
    if (!value) throw Error(t('Enter a regular expression'));
    let re;
    try { re = new RegExp(value,'u'); } catch { throw Error(t('Invalid regular expression')); }
    if (op === 'extract') {
      extra = [header[c]+' '+value];
      transform = v => {
        const match = re.exec(v);
        return [match?.[1] ?? match?.[0] ?? ''];
      };
    } else issue = v => !re.test(v);
  } else if (op === 'join' || op === 'compare') {
    if (!other?.length || other[0][key] == null) throw Error(t('Paste a table with headers'));
    right = indexBy(other.slice(1),key,t);
    const values = row => row.filter((_,i) => i !== key);
    if (op === 'join') {
      extra = values(other[0]);
      if (!extra.length) throw Error(t('Select at least two columns'));
      transform = v => right.has(v) ? values(right.get(v)) : [];
    } else {
      indexBy(body,c,t);
      issue = (v,row) => !right.has(v) || JSON.stringify(row.filter((_,i) => i !== c)) !== JSON.stringify(values(right.get(v)));
    }
  } else if (op === 'inconsistent') {
    const variants = new Map();
    const fold = v => v.trim().replace(/\s+/g,' ').toLowerCase();
    for (const row of body) {
      const k = fold(row[c]);
      if (!variants.has(k)) variants.set(k,new Set());
      variants.get(k).add(row[c]);
    }
    issue = v => variants.get(fold(v)).size > 1;
  } else if (op === 'auto') {
    const next = pattern(body[0]?.[c],body[1]?.[c],t);
    transform = (v,_,i) => v.trim() ? v : next(i);
  } else if (op === 'ids' || op === 'sequence') {
    if (!/^-?\d+$/.test(step) || !+step || (op === 'ids' && !/^-?\d+$/.test(start))) throw Error(t('Enter integers and a nonzero step'));
    transform = (_,row,i) => op === 'ids' ? value+String(BigInt(start)+BigInt(step)*BigInt(i)) : iso(date(start)+i*step*day,t);
  } else if (op === 'fill') {
    if (!value.trim()) throw Error(t('Enter a value'));
    transform = v => v.trim() ? v : value;
  } else if (op === 'replace') {
    if (!value) throw Error(t('Enter text to find'));
    transform = v => v.replaceAll(value,() => o.replacement);
  } else if (op === 'dates') transform = v => normalizeDate(v,o.order);
  else if (op === 'numbers') transform = v => normalizeNumber(v,o.order === 'comma');
  else if (op === 'number') issue = v => !Number.isFinite(number(v));
  else if (op === 'date') issue = v => !Number.isFinite(date(v));
  else if (op === 'required') issue = v => !v.trim();
  else if (op !== 'duplicates') throw Error(t('Unknown operation'));

  if (extra) result[0].push(...extra);
  body.forEach((row,i) => {
    const v = row[c], next = row.slice();
    let status, match;
    if (op === 'duplicates') {
      const id = JSON.stringify(row);
      if (seen.has(id)) {
        changes.push({row:i+1,status:'Remove',before:row});
        return;
      }
      seen.add(id);
    } else if (issue) {
      if (issue(v,row)) status = right ? right.has(v) ? 'Different' : 'Only here' : 'Check value';
      match = right?.get(v);
      right?.delete(v);
    } else {
      const output = transform(v,row,i);
      if (extra) next.push(...extra.map((_,j) => output[j]?.trim() ?? ''));
      else if (output === undefined) {
        if (v) status = 'Skipped';
      } else if (output !== v) next[c] = output.trim();
    }
    result.push(next);
    if (status || extra || next[c] !== v) changes.push({row:i+1,status,before:row,after:status ? undefined : next,
      match});
  });
  if (op === 'compare') for (const before of right.values()) changes.push({status:'Only in pasted table',before});
  return {result,changes,writable:!issue && changes.some(x => x.status !== 'Skipped')};
}
