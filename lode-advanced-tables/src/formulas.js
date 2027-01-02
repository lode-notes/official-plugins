const address = ({row,column}) => `@${row+1}$${column+1}`;
const refresh = new EventTarget();

export function formulaBar(live, controls, el, t, notes) {
  const bar = el(controls,'div');
  bar.className = 'advanced-formula';
  const input = el(el(bar,'label',t('Formula')),'input');
  input.placeholder = '@2$3=$1*$2';
  input.autocomplete = 'off';
  const save = el(bar,'button',t('Save'));
  save.type = 'button';
  const auto = el(el(bar,'label',t('Automatic recalculation')),'input');
  auto.type = 'checkbox';
  auto.checked = live.getViewSetting('recalculate') === true;
  const status = el(bar,'output');
  status.setAttribute('aria-live','polite');
  const suggestions = el(bar,'div');
  const colors = ['blue','green','orange','purple'];
  let decorations = [], dirty = false, timer, generation = 0, editing = false;
  let revision = live.read().revision;
  const source = () => live.formulas().lines.join(' :: ');
  const pathsFor = value => new Set(Array.from(
    value.matchAll(/"[^"]*"|\bREF\s*\(\s*"([^"]+)"/gi), m => m[1]).filter(Boolean));
  let unwatch;
  function watchNotes() {
    unwatch?.();
    unwatch = undefined;
    if (!auto.checked || !notes?.watchIndex) return;
    const paths = pathsFor(source());
    if (!paths.size || paths.size > 32) return;
    const previous = new Map();
    try {
      unwatch = notes.watchIndex(({documents}) => {
        const next = new Map();
        for (const {path,source} of documents) {
          if (paths.has(path)) next.set(path,source);
        }
        for (const path of paths) {
          if (previous.get(path) !== next.get(path)) schedule();
          previous.set(path,next.get(path));
        }
      });
    } catch {
      // The read in apply reports denied access without disabling local formulas.
    }
  }
  input.value = source();
  const clear = () => {
    decorations.splice(0).forEach(remove => remove());
    suggestions.replaceChildren();
  };
  function insert(value, length = 0) {
    input.setRangeText(value,input.selectionStart-length,input.selectionEnd,'end');
    input.focus();
    input.oninput();
  }
  function highlight() {
    clear();
    const {rows} = live.read();
    let i = 0;
    for (const match of input.value.matchAll(/"[^"]*"|@(\d+)\$(\d+)|\[([^\]]+)\]|\$(\d+)/g)) {
      if (match[0][0] === '"') continue;
      const column = match[3] ? rows[0].indexOf(match[3]) : Number(match[2] || match[4])-1;
      if (column < 0 || column >= rows[0].length) continue;
      const cls = 'advanced-ref-' + colors[i++ % colors.length];
      const label = el(suggestions,'span',match[0]);
      label.className = cls;
      const first = match[1] ? Number(match[1])-1 : 1;
      const end = match[1] ? first : rows.length-1;
      for (let row = first; row <= end && row < rows.length; row++) {
        if (row >= 0) decorations.push(live.decorate({row,column},cls));
      }
    }
    const prefix = input.value.slice(0,input.selectionStart).match(/\[[^\]]*$|[a-z]+$/i)?.[0];
    if (!prefix) return;
    const choices = [...live.formulas().functions.map(name => name.toUpperCase()+'('),
      ...rows[0].filter(Boolean).map(name => `[${name}]`),
      ...Array.from(input.value.matchAll(/(\[[^\]]+\])\s*=/g),m => m[1])];
    for (const choice of choices.filter(c => c.toLowerCase().startsWith(prefix.toLowerCase())).slice(0,6)) {
      const button = el(suggestions,'button',choice);
      button.type = 'button';
      button.onpointerdown = e => e.preventDefault();
      button.onclick = () => insert(choice,prefix.length);
    }
  }
  const unpick = live.pickCell(cell => {
    if (!editing) return false;
    insert(address(cell) + (/(?:^|::)\s*$/.test(input.value.slice(0,input.selectionStart)) ? '=' : ''));
    return true;
  });
  input.onfocus = () => { editing = true; highlight(); };
  input.onblur = event => {
    editing = false;
    if (!dirty) schedule();
    if (!suggestions.contains(event.relatedTarget)) clear();
  };
  input.oninput = () => { dirty = true; generation++; highlight(); };
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); save.click(); }
    if (e.key === 'Escape') {
      generation++;
      dirty = false;
      input.value = source();
      input.blur();
    }
  };
  async function apply(manual) {
    if (!manual && (!auto.checked || dirty || editing || !source())) return;
    const current = ++generation;
    const {revision: version} = live.read();
    const value = manual ? input.value.trim() : source();
    const paths = pathsFor(value);
    try {
      const sources = Object.create(null);
      if (paths.size > 32) throw Error('#LIMIT!');
      for (const path of paths) {
        if (!notes) throw Error('#REF!');
        try { sources[path] = await notes.read(path); } catch { throw Error('#REF!'); }
        if (current !== generation) return;
      }
      if (!live.calculate(version,value ? [value] : [],sources)) throw Error('#STALE!');
      dirty = false;
      status.textContent = '✓';
      input.removeAttribute('aria-invalid');
      if (manual) input.blur();
    } catch (error) {
      if (current !== generation) return;
      status.textContent = error.message.match(/^#[A-Z/]+[!?]?/)?.[0] || '#VALUE!';
      input.setAttribute('aria-invalid','true');
    }
  }
  save.onclick = () => apply(true);
  auto.onchange = () => {
    live.setViewSetting('recalculate',auto.checked);
    watchNotes();
    if (auto.checked) apply(false);
    else generation++;
  };
  function schedule() {
    clearTimeout(timer);
    if (auto.checked) timer = setTimeout(() => apply(false),250);
  }
  function linked() {
    if (/\bREF\s*\(/i.test(source())) schedule();
  }
  const stop = live.onChange(() => {
    const next = live.read().revision;
    if (revision === next) return;
    revision = next;
    if (!dirty) input.value = source();
    watchNotes();
    schedule();
    refresh.dispatchEvent(new Event('change'));
  });
  refresh.addEventListener('change',linked);
  watchNotes();
  schedule();
  return () => {
    generation++;
    clearTimeout(timer);
    unwatch?.();
    refresh.removeEventListener('change',linked);
    stop();
    unpick();
    clear();
  };
}
