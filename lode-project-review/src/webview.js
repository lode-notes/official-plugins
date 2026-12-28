import { scanIndex } from './findings.js';

const title = 'Project Review';
const categories = { broken: 'Broken links', overdue: 'Overdue tasks', suggested: 'Suggested links' };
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
  for (const [value, text] of Object.entries({ all: 'All findings', ...categories })) {
    const option = element('option', text);
    option.value = value;
    select.append(option);
  }
  const filter = element('label', 'Type ');
  filter.append(select);
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  const dismissedLabel = element('label', ' Show dismissed');
  dismissedLabel.prepend(checkbox);
  const refresh = button('Refresh findings', () => {
    if (index && !index.indexing) void scan(index);
  });
  toolbar.append(filter, dismissedLabel, refresh);
  const status = element('p', 'Waiting for the project index…');
  status.setAttribute('role', 'status');
  const error = element('p');
  error.setAttribute('role', 'alert');
  const list = element('ul');
  const paging = element('div');
  paging.className = 'review-controls';
  const previous = button('Previous page', () => { page--; render(); });
  const next = button('Next page', () => { page++; render(); });
  paging.append(previous, next);
  paging.hidden = true;
  section.append(toolbar, status, error, list, paging);

  const storage = dismissals(api.project);
  let hidden = new Set();
  let canDismiss = true;
  try {
    hidden = storage.read();
  } catch {
    canDismiss = false;
    checkbox.disabled = true;
    error.textContent = 'Saved dismissals are unavailable.';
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
        !checksEnabled ? 'All checks are turned off in Project Review settings.' :
          visible.length ? `Showing ${start + 1}–${end} of ${visible.length} findings.` :
          checkbox.checked ? 'No dismissed findings match this filter.' : 'No findings match this filter.',
        skipped ? `${skipped} notes could not be scanned.` : '',
        scanned !== index ? 'Project changed. Refresh findings for the latest results.' : '',
      ].filter(Boolean).join(' ');
    }
    list.replaceChildren(...visible.slice(start, end).map((finding) => {
      const row = element('li');
      const { id, kind, label, detail, path } = finding;
      const heading = element('strong', label);
      const context = element('p', `${categories[kind]} · ${path}${detail ? ` · ${detail}` : ''}`);
      const actions = element('div');
      actions.className = 'review-controls';
      actions.append(button('Open source', async () => {
        try {
          await api.notes.openAt(path, finding);
        } catch {
          if (!signal.aborted) error.textContent = 'Could not open the source note. Refresh findings and try again.';
        }
      }));
      if (canDismiss) actions.append(button(checkbox.checked ? 'Restore' : 'Dismiss', () => {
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
          error.textContent = 'Could not save the dismissal.';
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
    status.textContent = 'Scanning project notes…';
    try {
      const settings = getSettings();
      const checks = {
        broken: settings['check-broken-links'] !== false,
        overdue: settings['check-overdue-tasks'] !== false,
        suggested: settings['suggest-note-links'] !== false,
      };
      const result = await scanIndex(snapshot, api.notes, api.markdown.parse, signal, checks);
      if (signal.aborted) return;
      findings = result;
      checksEnabled = checks.broken || checks.overdue || checks.suggested;
      skipped = checksEnabled ? Math.max(snapshot.skipped, snapshot.notes.length - snapshot.documents.length) : 0;
      scanned = snapshot;
      page = 0;
      scanning = false;
      render();
    } catch (failure) {
      if (!signal.aborted) status.textContent = `Could not scan the project: ${failure.message ?? failure}`;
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
    stop = api.notes.watchIndex((snapshot) => {
      index = snapshot;
      if (!started && !snapshot.indexing) void scan(snapshot);
      else {
        refresh.disabled = scanning || snapshot.indexing;
        if (scanned && !scanning) render();
      }
    });
  } catch {
    status.textContent = 'Allow Project Review to read project notes in plugin settings.';
  }
  return () => { stop?.(); section.remove(); };
}

export function activate(api) {
  const view = 'project-review';
  let settings = api.settings ?? {};
  api.onSettingsChange?.((values) => { settings = values; });
  api.commands.register('open-project-review', {
    title: 'Open project review', keywords: 'findings broken links overdue tasks unlinked mentions',
    async run() {
      if (!api.notes?.links || !api.markdown.parse) {
        await api.dialogs.open({ title, mount(root) {
          root.textContent = 'Project Review needs a compatible Lode build with link inspection.';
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
    .lode-project-review ul { list-style: none; padding: 0; margin: 0; }
    .lode-project-review li { padding: .75rem 0; border-top: 1px solid var(--border); }
    .lode-project-review li p { margin: .3rem 0; color: var(--muted); }
  `);
}
