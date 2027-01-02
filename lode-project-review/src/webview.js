import { t } from './translate.js';
import { attachmentTotal, editDays, mostEdited } from './overview.js';
import { scanIndex } from './findings.js';


const perPage = 40;

function dismissals(project) {
  const key = `lode.project-review.dismissed.v1:${project}`;
  return {
    read() {
      const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
      return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []);
    },
    write(ids) {
      localStorage.setItem(key, JSON.stringify([...ids]));
    },
  };
}

function mount(root, signal, api, getSettings) {
  const categories = { broken: t('Broken links'), overdue: t('Overdue tasks'), suggested: t('Suggested links') };
  const section = root.ownerDocument.createElement('section');
  section.className = 'lode-project-review';
  root.append(section);
  const element = (tag, text = '') => {
    const node = root.ownerDocument.createElement(tag);
    node.textContent = text;
    return node;
  };
  const button = (text, run) => {
    const node = element('button', text);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  };
  const toolbar = element('div');
  toolbar.className = 'review-controls';
  const select = element('select');
  for (const [value, text] of Object.entries({ all: t('All findings'), ...categories })) {
    const option = element('option', text);
    option.value = value;
    select.append(option);
  }
  const filter = element('label', t('Type') + ' ');
  filter.append(select);
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  const dismissedLabel = element('label', ' ' + t('Show dismissed'));
  dismissedLabel.prepend(checkbox);
  const refresh = button(t('Refresh findings'), () => {
    if (index && !index.indexing) void scan(index);
  });
  toolbar.append(filter, dismissedLabel, refresh);
  const status = element('p', t('Waiting for the project index…'));
  status.setAttribute('role', 'status');
  const error = element('p');
  error.setAttribute('role', 'alert');
  const list = element('ul');
  const paging = element('div');
  paging.className = 'review-controls';
  const previous = button(t('Previous page'), () => { page--; render(); });
  const next = button(t('Next page'), () => { page++; render(); });
  paging.append(previous, next);
  paging.hidden = true;
  const overview = element('div');
  overview.className = 'review-overview';
  let tags;
  let stopTags, counting;
  function heatmap(panel, changes, weeks) {
    panel.className = 'review-heatmap';
    const { days, undated } = editDays(changes, weeks);
    const grid = element('div');
    grid.className = 'review-days';
    const detail = element('div');
    detail.setAttribute('aria-live', 'polite');
    const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
    const total = days.reduce((sum, day) => sum + day.count, 0);
    const peak = Math.max(1, ...days.map(day => day.count));
    let selected;
    function selectDay(cell) {
      if (selected) {
        selected.tabIndex = -1;
        selected.setAttribute('aria-pressed', 'false');
      }
      selected = cell;
      cell.tabIndex = 0;
      cell.setAttribute('aria-pressed', 'true');
      detail.textContent = cell.title;
    }
    for (const weekday of [t('Mon'), '', t('Wed'), '', t('Fri'), '', t('Sun')]) grid.append(element('span', weekday));
    const cells = days.map(({ date, count }, i) => {
      const cell = button('', () => selectDay(cell));
      cell.title = count === 1 ? t('{date} · 1 edit', { date: format.format(date) }) : t('{date} · {count} edits', { date: format.format(date), count });
      cell.setAttribute('aria-label', cell.title);
      cell.setAttribute('aria-pressed', 'false');
      cell.tabIndex = -1;
      cell.style.setProperty('--fill', (count ? 25 + 75 * Math.sqrt(count / peak) : 0) + '%');
      cell.onkeydown = event => {
        const step = { ArrowUp:-1, ArrowDown:1, ArrowLeft:-7, ArrowRight:7 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = cells[i + step];
        if (next) { selectDay(next); next.focus(); }
      };
      grid.append(cell);
      return cell;
    });
    selectDay(cells.at(-1));
    panel.append(element('div', t('{start} - {end} · {edits}', {
      start: days[0].date.toLocaleDateString(),
      end: days.at(-1).date.toLocaleDateString(),
      edits: t('Recorded edits: {count}', { count: total }),
    })), grid, detail);
    if (undated || !total) panel.append(element('small', undated
      ? t('Older edits without dates are excluded.') : t('No dated edits recorded in this period.')));
    grid.scrollLeft = grid.scrollWidth;
  }

  async function summarize(snapshot, stats, settings) {
    counting?.abort();
    counting = new AbortController();
    const countSignal = counting.signal;
    overview.replaceChildren();
    if (!stats) return;
    const limit = Number(settings['overview-limit'] ?? 5);
    const group = title => {
      const panel = element('div');
      panel.append(element('strong', title));
      overview.append(panel);
      return panel;
    };
    const totals = group(t('Project overview'));
    totals.append(element('div', t('Notes · {count}', { count: snapshot.notes.length })), element('div', t('Open tasks · {count}', { count: stats.open })));
    const size = element('div', t('Counting attachments…'));
    totals.append(size);
    const edits = group(t('Most edited · recent changes'));
    const popular = group(t('Top tags · notes'));
    for (const tag of [...tags ?? []].sort((a,b) => b.paths.length - a.paths.length || a.name.localeCompare(b.name)).slice(0, limit)) {
      popular.append(element('div', tag.name + ' · ' + tag.paths.length));
    }
    if (!tags?.length) popular.append(element('div', tags ? t('No tags yet') : t('Tag index unavailable')));
    try {
      const changes = await api.notes.recentChanges();
      if (countSignal.aborted) return;
      const weeks = Number(settings['heatmap-weeks'] ?? 12);
      if ([4, 12, 26].includes(weeks)) heatmap(group(t('Edit heatmap')), changes, weeks);
      const top = mostEdited(snapshot.notes, changes).slice(0, limit);
      for (const [path, count] of top) edits.append(button(path + ' · ' + count, async () => {
        try { await api.notes.open(path); } catch { error.textContent = t('Could not open the source note. Refresh findings and try again.'); }
      }));
      if (!top.length) edits.append(element('div', t('No recent edits')));
    } catch { edits.append(element('div', t('Edit history unavailable'))); }
    size.textContent = await attachmentTotal(api.projectFiles, settings['attachment-size'] !== false, countSignal);
  }
  section.append(overview, toolbar, status, error, list, paging);

  const storage = dismissals(api.project);
  let hidden = new Set();
  let canDismiss = true;
  try {
    hidden = storage.read();
  } catch {
    canDismiss = false;
    checkbox.disabled = true;
    error.textContent = t('Saved dismissals are unavailable.');
  }
  let index;
  let findings = [];
  let skipped = 0;
  let checksEnabled = true;
  let page = 0;
  let started = false;
  let scanning = false;
  let scanned;
  refresh.disabled = true;
  const render = () => {
    if (!scanned) return;
    const visible = findings.filter(({ id, kind }) => hidden.has(id) === checkbox.checked
      && (select.value === 'all' || select.value === kind));
    page = Math.min(page, Math.max(0, Math.ceil(visible.length / perPage) - 1));
    const start = page * perPage;
    const end = Math.min(visible.length, start + perPage);
    if (!scanning) {
      status.textContent = [
        !checksEnabled ? t('All checks are turned off in Project Review settings.') :
          visible.length ? t('Showing {start}–{end} of {count} findings.', { start: start + 1, end, count: visible.length }) :
          checkbox.checked ? t('No dismissed findings match this filter.') : t('No findings match this filter.'),
        skipped ? t('{count} notes could not be scanned.', { count: skipped }) : '',
        scanned !== index ? t('Project changed. Refresh findings for the latest results.') : '',
      ].filter(Boolean).join(' ');
    }
    list.replaceChildren(...visible.slice(start, end).map((finding) => {
      const row = element('li');
      const { id, kind, label, detail, path } = finding;
      const heading = element('strong', label);
      const context = element('p', `${categories[kind]} · ${path}${detail ? ` · ${detail}` : ''}`);
      const actions = element('div');
      actions.className = 'review-controls';
      actions.append(button(t('Open source'), async () => {
        try {
          await api.notes.openAt(path, finding);
        } catch {
          if (!signal.aborted) error.textContent = t('Could not open the source note. Refresh findings and try again.');
        }
      }));
      if (canDismiss) actions.append(button(checkbox.checked ? t('Restore') : t('Dismiss'), () => {
        const updated = new Set(hidden);
        if (updated.has(id)) updated.delete(id);
        else updated.add(id);
        try {
          storage.write(updated);
          hidden = updated;
          error.textContent = '';
          render();
          select.focus();
        } catch {
          error.textContent = t('Could not save the dismissal.');
        }
      }));
      row.append(heading, context, actions);
      return row;
    }));
    paging.hidden = visible.length <= perPage;
    previous.disabled = page === 0;
    next.disabled = end === visible.length;
  };

  async function scan(snapshot) {
    started = true;
    scanning = true;
    refresh.disabled = true;
    status.textContent = t('Scanning project notes…');
    try {
      const settings = getSettings();
      const stats = settings.overview === false ? undefined : { open: 0 };
      const checks = {
        stats,
        broken: settings['check-broken-links'] !== false,
        overdue: settings['check-overdue-tasks'] !== false,
        suggested: settings['suggest-note-links'] !== false,
      };
      const result = await scanIndex(snapshot, api.notes, api.markdown.parse, signal, checks);
      if (signal.aborted) return;
      void summarize(snapshot, stats, settings);
      findings = result;
      checksEnabled = checks.broken || checks.overdue || checks.suggested;
      skipped = checksEnabled || stats ? Math.max(snapshot.skipped, snapshot.notes.length - snapshot.documents.length) : 0;
      scanned = snapshot;
      page = 0;
      scanning = false;
      render();
    } catch (failure) {
      if (!signal.aborted) status.textContent = t('Could not scan the project: {reason}', { reason: failure.message ?? failure });
    } finally {
      scanning = false;
      refresh.disabled = !index || index.indexing;
    }
  }

  for (const control of [select, checkbox]) {
    control.addEventListener('change', () => { page = 0; render(); });
  }
  let stop;
  try {
    stopTags = api.notes.watchTags?.(values => { tags = values; });
    stop = api.notes.watchIndex((snapshot) => {
      index = snapshot;
      if (!started && !snapshot.indexing) void scan(snapshot);
      else {
        refresh.disabled = scanning || snapshot.indexing;
        if (scanned && !scanning) render();
      }
    });
  } catch {
    status.textContent = t('Allow Project Review to read project notes in plugin settings.');
  }
  return () => { counting?.abort(); stop?.(); stopTags?.(); section.remove(); };
}

export function activate(api) {
  const title = t('Project Review');
  const view = 'project-review';
  let settings = api.settings ?? {};
  api.onSettingsChange?.((values) => { settings = values; });
  api.commands.register('open-project-review', {
    title: t('Open project review'), keywords: 'overview heatmap activity most edited tags attachments findings broken links overdue tasks unlinked mentions',
    async run() {
      if (!api.notes?.links || !api.markdown?.parse) {
        await api.dialogs.open({ title, mount(root) {
          root.textContent = t('Project Review needs a compatible Lode build with link inspection.');
        } });
        return;
      }
      const existing = api.workspace.getViews(view)[0];
      if (existing) await existing.focus();
      else await api.workspace.createView(view);
    },
  });
  api.workspace.registerViewType(view, { title, create: () => ({
    mount: (root, signal) => mount(root, signal, api, () => settings),
  }) });
  api.addStyle(`
    .lode-project-review { height: 100%; overflow: auto; padding: 1rem; overflow-wrap: anywhere; }
    .lode-project-review .review-controls:not([hidden]) { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
    .lode-project-review .review-overview:not(:empty) { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr)); gap:.75rem; margin-bottom:1rem; }
    .lode-project-review .review-overview > div { border:1px solid var(--border); border-radius:.6rem; padding:.8rem; line-height:1.7; }
    .lode-project-review .review-overview button { display:block; max-width:100%; white-space:normal; text-align:left; margin-top:.25rem; }
    .lode-project-review .review-heatmap { grid-column:1/-1; min-width:0; }
    .lode-project-review .review-days { display:grid; grid-auto-flow:column; grid-template-rows:repeat(7,1.35rem); grid-template-columns:2.4rem; grid-auto-columns:minmax(1.35rem,2rem); gap:3px; overflow-x:auto; padding:4px; margin:.4rem 0; font-size:.8rem; }
    .lode-project-review .review-overview .review-days button { border:0; border-radius:4px; padding:0; margin:0; width:100%; height:100%; min-height:0; min-width:0; background:color-mix(in srgb,var(--accent, #429c84) var(--fill),color-mix(in srgb,currentColor 9%,transparent)); }
    .lode-project-review .review-days :is([aria-pressed=true],button:hover,button:focus-visible) { outline:2px solid currentColor; outline-offset:1px; }
    .lode-project-review ul { list-style: none; padding: 0; margin: 0; }
    .lode-project-review li { padding: .75rem 0; border-top: 1px solid var(--border); }
    .lode-project-review li p { margin: .3rem 0; color: var(--muted); }
    @media (pointer: coarse) {
      .lode-project-review :is(button, select, label) { min-height: 44px; max-width: 100%; }
      .lode-project-review label { display: inline-flex; align-items: center; gap: .4rem; flex-wrap: wrap; }
    }
  `);
}
