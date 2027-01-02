import { localeCode, translator } from '/i18n.js';
import { openStore } from '/store.js';

const language = localeCode(navigator.language);
const dictionary = language !== 'en'
  ? await fetch(`/locales/${language}.json`).then((response) => response.json()).catch(() => ({}))
  : {};
const t = translator(dictionary);
document.documentElement.lang = Object.keys(dictionary).length ? language : 'en';
document.documentElement.dir = document.documentElement.lang === 'ar' ? 'rtl' : 'ltr';
const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map((element) => [element.id, element]));
for (const [id, text] of Object.entries({
  title: t('Lode Browser Editor'),
  sync: t('Sync now'),
  cache: t('Cache all notes'),
  'filter-label': t('Filter notes'),
  'editor-label': t('Markdown'),
  'server-label': t('Server version'),
  keep: t('Save my edited version'),
  'use-server': t('Use server version'),
  download: t('Download Markdown'),
})) ui[id].textContent = text;
document.title = ui.title.textContent;

function status(text) {
  if (ui.status.textContent !== text) ui.status.textContent = text;
}

function apiError(response) {
  return Object.assign(new Error(), { status: response.status });
}

async function request(url, options = {}) {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000), ...options });
  return response;
}

async function start() {
  let store;
  try {
    store = await openStore();
  } catch {
    status(t('Browser storage is unavailable. Editing is disabled.'));
    return;
  }
  let project = await store.project();
  const notes = new Map((await store.notes()).map((note) => [note.path, note]));
  const unsaved = new Set();
  const dirty = (note) => note.text !== note.baseText;
  const hasConflict = (note) => Object.hasOwn(note, 'conflict');
  let current = '';
  let working = false;
  let saving = 0;
  let offline = false;
  let wrongProject = false;
  let skipped = 0;
  let tooLarge = false;
  let workerReady = false;

  function showStatus() {
    const pending = [...notes.values()].filter((note) => dirty(note) || hasConflict(note)).length;
    if (unsaved.size) status(t('Some edits could not be saved in this browser. Download them before closing.'));
    else if (wrongProject) status(t('This address now serves a different project. Cached notes were kept.'));
    else if (saving) status(t('Saving on this device…'));
    else if (working) status(t('Checking the server…'));
    else if (offline) status(t('Server unavailable. Edits waiting to sync: {count}.', { count: pending }));
    else if (tooLarge) status(t('A draft is larger than 1 MiB. Shorten it or download it.'));
    else if (pending) status(t('Edits waiting to sync: {count}.', { count: pending }));
    else if (skipped) status(t('Cached notes available offline. Notes skipped: {count}.', { count: skipped }));
    else if (workerReady) status(t('Up to date. Cached notes are available offline.'));
    else status(t('Up to date. Offline startup is not ready.'));
  }

  function renderList() {
    const query = ui.filter.value.toLowerCase();
    const paths = new Set([...(project?.paths ?? []), ...notes.keys()]);
    const list = document.createDocumentFragment();
    for (const path of [...paths].sort()) {
      if (!path.toLowerCase().includes(query)) continue;
      const note = notes.get(path);
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = note && hasConflict(note) ? t('{path} — conflict', { path })
        : note && dirty(note) ? t('{path} — pending', { path }) : path;
      if (path === current) button.setAttribute('aria-current', 'true');
      button.disabled = offline && !note;
      button.addEventListener('click', () => {
        current = path;
        renderEditor(true);
        renderList();
        if (!note && !working) void sync();
      });
      item.append(button);
      list.append(item);
    }
    ui.notes.replaceChildren(list);
  }

  function renderEditor(replaceText = false) {
    const note = notes.get(current);
    ui.document.hidden = !current;
    ui.path.textContent = current;
    ui.editor.disabled = !note;
    if (replaceText) ui.editor.value = note?.text ?? '';
    ui.download.disabled = !note;
    const conflict = note && hasConflict(note);
    ui.conflict.hidden = !conflict;
    ui.keep.hidden = ui['use-server'].hidden = ui['server-copy'].hidden = !note?.conflict;
    ui['conflict-text'].textContent = conflict
      ? note.conflict
        ? t('The server copy changed. Compare both versions, then choose what to save.')
        : t('The note was removed or moved on the server. Download your edited copy to keep it.')
      : '';
    ui['server-text'].textContent = note?.conflict?.text ?? '';
  }

  async function save(note) {
    notes.set(note.path, note);
    unsaved.add(note.path);
    saving++;
    showStatus();
    try {
      await store.saveNote(note);
      if (notes.get(note.path) === note) unsaved.delete(note.path);
    } catch {
      // Keep the latest text in memory and let the user download it.
    } finally {
      saving--;
      showStatus();
    }
  }

  const noteUrl = (path) => `/api/note?${new URLSearchParams({ path, project: project.id })}`;

  async function refreshNote(path) {
    const previous = notes.get(path);
    if (previous && (dirty(previous) || hasConflict(previous))) return true;
    const response = await request(noteUrl(path));
    if ([404, 413, 422].includes(response.status)) return false;
    if (!response.ok) throw apiError(response);
    const remote = await response.json();
    if (notes.get(path) === previous && remote.revision !== previous?.base) {
      await save({ path, text: remote.text, baseText: remote.text, base: remote.revision });
      if (path === current && notes.get(path)?.text === remote.text) renderEditor(true);
    }
    return true;
  }

  async function upload(note) {
    if (!dirty(note) || hasConflict(note) || unsaved.has(note.path)) return;
    const response = await request(noteUrl(note.path), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base: note.base, text: note.text }),
    });
    if (response.status === 413) {
      tooLarge = true;
      return;
    }
    if (!response.ok && response.status !== 409) throw apiError(response);
    const result = await response.json();
    const latest = notes.get(note.path);
    if (Object.hasOwn(result, 'conflict')) await save({ ...latest, conflict: result.conflict });
    else if (result.note) {
      await save({ ...latest, baseText: result.note.text, base: result.note.revision });
    }
  }

  async function sync(cacheAll = false) {
    if (working || wrongProject) return;
    working = true;
    ui.sync.disabled = ui.cache.disabled = true;
    skipped = 0;
    tooLarge = false;
    showStatus();
    try {
      const response = await request('/api/project');
      if (!response.ok) throw apiError(response);
      const remote = await response.json();
      if (project && remote.id !== project.id) {
        wrongProject = true;
        return;
      }
      if (!project || JSON.stringify(project.paths) !== JSON.stringify(remote.paths)) {
        await store.saveProject(remote);
        project = remote;
      }
      offline = false;
      for (const path of unsaved) await save(notes.get(path));
      for (const note of [...notes.values()]) await upload(notes.get(note.path));
      if (cacheAll) {
        void navigator.storage?.persist?.().catch(() => {});
        for (const path of project.paths) {
          if (!await refreshNote(path)) skipped++;
          if (unsaved.size) break;
        }
      }
      if (current && !await refreshNote(current) && !cacheAll) skipped++;
    } catch (error) {
      if (error.status === 412) wrongProject = true;
      else offline = true;
    } finally {
      working = false;
      ui.sync.disabled = ui.cache.disabled = wrongProject;
      renderList();
      renderEditor();
      showStatus();
      if (current && !notes.has(current) && !offline && !wrongProject && skipped) {
        status(t('This note is unavailable, too large, or not valid UTF-8.'));
      }
    }
  }

  ui.filter.oninput = renderList;
  ui.sync.onclick = () => void sync();
  ui.cache.onclick = () => void sync(true);
  ui.editor.oninput = () => {
    const note = notes.get(current);
    const text = note.baseText.includes('\r\n') ? ui.editor.value.replace(/\n/g, '\r\n') : ui.editor.value;
    const draft = { ...note, text };
    const saved = save(draft);
    if (dirty(note) !== dirty(draft)) void saved.then(renderList);
  };
  ui.keep.onclick = async () => {
    const { conflict, ...note } = notes.get(current);
    if (!conflict) return;
    await save({ ...note, base: conflict.revision, baseText: conflict.text });
    renderEditor();
    void sync();
  };
  ui['use-server'].onclick = async () => {
    const { conflict, path } = notes.get(current);
    if (!conflict || !confirm(t('Replace your edited copy with the server version?'))) return;
    const note = { path, text: conflict.text, baseText: conflict.text, base: conflict.revision };
    await save(note);
    if (current === path && notes.get(path) === note) renderEditor(true);
    renderList();
  };
  ui.download.onclick = () => {
    const note = notes.get(current);
    const url = URL.createObjectURL(new Blob([note.text], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = note.path.split('/').at(-1);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  window.addEventListener('beforeunload', (event) => {
    if (saving || unsaved.size) event.preventDefault();
  });
  window.addEventListener('online', () => void sync());
  window.addEventListener('focus', () => void sync());
  setInterval(() => { if (!document.hidden) void sync(); }, 8000);
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => {
      workerReady = true;
      showStatus();
    }).catch(() => {});
  }
  renderList();
  await sync();
}

if (navigator.locks) {
  status(t('Waiting for the other Browser Editor window to close…'));
  void navigator.locks.request('lode-browser-editor', async () => {
    const closed = new Promise((resolve) => window.addEventListener('pagehide', resolve, { once: true }));
    await start();
    // Keep this origin's draft store single-writer until the browser closes this page.
    await closed;
  }).catch(() => status(t('Browser storage is unavailable. Editing is disabled.')));
  // A restored page must reacquire the editing lock.
  window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
} else {
  status(t('Open this editor in a current browser over HTTPS or localhost.'));
}
