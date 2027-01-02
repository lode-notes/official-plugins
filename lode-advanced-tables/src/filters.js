const day = 86400000;
export function date(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return NaN;
  const n = Date.parse(value);
  return Number.isFinite(n) && new Date(n).toISOString().startsWith(value) ? n : NaN;
}
export function number(value) {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(+value) ? +value : NaN;
}

export function options(t) {
  return [
    [t('Text'), [
      ['contains',t('Contains'),'text'], ['not',t('Does not contain'),'text'],
      ['starts',t('Starts with'),'text'], ['ends',t('Ends with'),'text'],
      ['equals',t('Equals'),'text'], ['empty',t('Is empty')], ['regex',t('Regex'),'text']]],
    [t('Numbers'), [
      ['equal',t('Equals'),'number'], ['gt',t('Greater than'),'number'], ['lt',t('Less than'),'number'],
      ['between',t('Between'),'number',true], ['positive',t('Is positive')], ['negative',t('Is negative')],
      ['blank',t('Is empty')]]],
    [t('Dates'), [
      ['before',t('Before'),'date'], ['after',t('After'),'date'], ['today',t('Today')],
      ['week',t('This week')], ['month',t('This month')], ['last',t('Last 30 days')],
      ['range',t('Custom range'),'date',true]]],
    [t('Cells'), [
      ['values',t('Unique values')], ['duplicate',t('Duplicate values')], ['color',t('Colored')],
      ['format',t('Formatted')], ['tag',t('Has tag'),'text'], ['link',t('Has link'),'text'],
      ['checked',t('Checked')], ['unchecked',t('Unchecked')]]]
  ];
}

export function matcher(rows, sensitive, now = new Date()) {
  const fold = s => sensitive ? s : s.toLocaleLowerCase();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = today - ((now.getDay()+6)%7)*day;
  const values = column => {
    const unique = new Map();
    for (const row of rows) {
      const text = row[column]?.text ?? '';
      const key = fold(text);
      if (!unique.has(key)) unique.set(key, {text, count:0});
      unique.get(key).count++;
    }
    return unique;
  };
  function compile({column, op, a = '', b = '', selected, exclude}) {
    const term = fold(a);
    const regex = op === 'regex' && new RegExp(a, sensitive ? 'u' : 'iu');
    const counts = op === 'duplicate' && values(column);
    function test({text, element}) {
      const s = fold(text);
      const raw = text.trim();
      const marked = selector => element?.matches(selector) || element?.querySelector(selector);
      switch (op) {
        case 'contains': case 'not': return s.includes(term);
        case 'starts': return s.startsWith(term);
        case 'ends': return s.endsWith(term);
        case 'equals': return s === term;
        case 'empty': case 'blank': return !raw;
        case 'regex': return regex.test(text);
        case 'equal': return number(raw) === number(a);
        case 'gt': return number(raw) > number(a);
        case 'lt': return number(raw) < number(a);
        case 'between': return number(raw) >= number(a) && number(raw) <= number(b);
        case 'positive': return number(raw) > 0;
        case 'negative': return number(raw) < 0;
        case 'before': return date(raw) < date(a);
        case 'after': return date(raw) > date(a);
        case 'range': return date(raw) >= date(a) && date(raw) <= date(b);
        case 'overdue': return date(raw) < today;
        case 'today': return date(raw) === today;
        case 'week': return date(raw) >= monday && date(raw) < monday + 7*day;
        case 'month': return Number.isFinite(date(raw)) && raw.slice(0,7) === new Date(today).toISOString().slice(0,7);
        case 'last': return date(raw) >= today - 29*day && date(raw) <= today;
        case 'values': return selected.has(s);
        case 'duplicate': return raw && counts.get(s)?.count > 1;
        case 'color': return /==.+?==|<mark\b|<[^>]+\b(?:color|background)\s*[:=]/i.test(text)
          || [...text.matchAll(/[\])]\{([^{}]+)\}/g)].some(m => m[1].split(',').some(part =>
            /^(?:bg:|#|(?!(?:u|bold|italic|sup|sub|sc|smallcaps)$)[a-z]+$)/i.test(part.trim())))
          || marked('mark,[style*="color:"],[style*="background:"],[color]');
        case 'format': return /(\*\*|__|~~|==|`|\*|_).+?\1|<(?:strong|em|mark|b|i|u|del|code)\b|[\])]\{[^{}]+\}/i.test(text)
          || marked('strong,em,mark,b,i,u,del,s,code,sub,sup,[style*="font-"],[style*="color:"],[style*="text-decoration"]');
        case 'tag': return [...s.matchAll(/(?:^|\s)#([\p{L}\p{M}\p{N}_/-]+)/gu)]
          .some(m => !term || m[1] === term.replace(/^#/,''));
        case 'link': return [...s.matchAll(/\[\[.+?\]\]|\[[^\]]*\]\([^)]+\)|https?:\/\/\S+/gi)].some(m => m[0].includes(term))
          || [...(element?.querySelectorAll('a:not([data-kind="tag"])') ?? [])].some(link =>
            fold(`${link.textContent} ${link.dataset.target ?? link.getAttribute('href') ?? ''}`).includes(term));
        case 'checked': return /\[[xX]\](?![\]({])|☑/.test(text) || marked('input[type=checkbox]:checked');
        case 'unchecked': return /\[ \]|☐/.test(text) || marked('input[type=checkbox]:not(:checked)');
      }
    }
    const invert = Boolean(exclude) !== (op === 'not');
    return row => {
      const match = column === '*' ? row.some(test) : !!test(row[column] ?? {text:''});
      return invert ? !match : match;
    };
  }
  return {compile, values, fold};
}

export function combine(tests, mode) {
  return row => mode === 'or' ? tests.some(test => test(row)) : tests.every(test => test(row));
}
