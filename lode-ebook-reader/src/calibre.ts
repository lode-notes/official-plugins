import { t } from './translate.js';
import type { PluginProjectFiles, PluginSavedMountInfo, TrustedPluginDesktop } from '@lode/plugin-sdk';
import { readBook } from './book';

interface CalibreBook {
  id: number;
  uuid: string | null;
  title: string;
  authors: string;
  series: string | null;
  tags: string;
  hasEpub: boolean;
}

interface Catalog {
  books: CalibreBook[];
  truncated: boolean;
}

export interface CalibreLibrary {
  canImport: boolean;
  books(mount: string): Promise<Catalog>;
  epub(mount: string, id: number, uuid: string | null): Promise<Uint8Array<ArrayBuffer>>;
}

const view = 'calibre-library';
const pageSize = 50;
const styles = `
  .lode-calibre { height: 100%; overflow: auto; padding: 1rem; }
  .lode-calibre-controls, .lode-calibre-pages { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
  .lode-calibre-pages[hidden] { display: none; }
  .lode-calibre-list { list-style: none; padding: 0; }
  .lode-calibre-list li { display: flex; justify-content: space-between; align-items: center; gap: 1rem;
    padding: .65rem 0; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
  .lode-calibre-list li button { flex: none; }
`;

export function registerCalibre(api: TrustedPluginDesktop, files: PluginProjectFiles, library: CalibreLibrary) {
  api.addStyle(styles);
  api.workspace.registerView(view, t('Calibre Library'), (root, { signal }) => {
    mountLibrary(root, signal, api, files, library);
  });
  const open = () => api.workspace.openView(view);
  api.commands.register(view, {
    title: t('Lode Reader: Calibre Library'),
    keywords: 'connect browse import books epub',
    async run() { await open(); },
  });
  return open;
}

function load(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function remember(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Storage can be disabled. */ }
}

function mountLibrary(root: HTMLElement, signal: AbortSignal, api: TrustedPluginDesktop,
  files: PluginProjectFiles, library: CalibreLibrary) {
  const section = document.createElement('section');
  section.className = 'lode-calibre';
  const heading = document.createElement('h2');
  heading.textContent = t('Calibre Library');
  const controls = document.createElement('div');
  controls.className = 'lode-calibre-controls';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const list = document.createElement('ul');
  list.className = 'lode-calibre-list';
  const pages = document.createElement('div');
  pages.className = 'lode-calibre-pages';
  const count = document.createElement('span');
  const filter = document.createElement('input');
  filter.type = 'search';
  filter.placeholder = t('Filter by title, author, series, or tag');
  filter.setAttribute('aria-label', filter.placeholder);
  const mounts = api.files.mounts;
  const key = `lode.ebook.calibre.mount.${api.project}`;
  let active: PluginSavedMountInfo | undefined;
  let catalog: Catalog | undefined;
  let matches: CalibreBook[] = [];
  let page = 0;
  let busy = false;

  function button(parent: HTMLElement, label: string, run: () => void) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = label;
    item.addEventListener('click', run);
    parent.append(item);
    return item;
  }

  function run(task: () => Promise<void>) {
    if (busy || signal.aborted) return;
    busy = true;
    draw();
    void task().catch((error) => {
      if (!signal.aborted) status.textContent = error instanceof Error ? error.message : String(error);
    }).finally(() => {
      busy = false;
      if (!signal.aborted) draw();
    });
  }

  async function connect(mount: PluginSavedMountInfo) {
    status.textContent = t('Reading Calibre catalog…');
    let result: Catalog;
    try { result = await library.books(mount.id); }
    catch (error) {
      throw new Error(t('{library}: {error}', { library: mount.name, error: error instanceof Error ? error.message : String(error) }));
    }
    signal.throwIfAborted();
    active = mount;
    catalog = result;
    remember(key, mount.id);
    status.textContent = [
      t('Connected to {library}.', { library: mount.name }),
      result.truncated ? t('Showing the first 50,000 books by title.') : '',
      library.canImport ? '' : t('Allow attachment and folder writes for Lode Reader to import books.'),
    ].filter(Boolean).join(' ');
    updateMatches();
  }

  const choose = button(controls, t('Connect Calibre library'), () => run(async () => {
    const selected = await mounts.request('read');
    if (selected && !signal.aborted) await connect(selected);
  }));
  const refresh = button(controls, t('Refresh'), () => {
    const mount = active;
    if (mount) run(() => connect(mount));
  });
  controls.append(filter);
  const previous = button(pages, t('Previous page'), () => { page--; draw(); });
  pages.append(count);
  const next = button(pages, t('Next page'), () => { page++; draw(); });
  section.append(heading, controls, status, list, pages);
  root.replaceChildren(section);
  status.textContent = t('Choose the Calibre library folder containing metadata.db.');
  filter.addEventListener('input', updateMatches);

  function updateMatches() {
    const words = filter.value.toLocaleLowerCase().trim().split(/\s+/u).filter(Boolean);
    matches = (catalog?.books ?? []).filter(({ title, authors, series, tags }) => {
      const text = [title, authors, series, tags].join(' ').toLocaleLowerCase();
      return words.every((word) => text.includes(word));
    });
    page = 0;
    draw();
  }

  function draw() {
    choose.disabled = busy;
    choose.textContent = active ? t('Change Calibre library') : t('Connect Calibre library');
    refresh.disabled = busy;
    refresh.hidden = !active;
    filter.hidden = !active;
    pages.hidden = !active;
    previous.disabled = page === 0;
    next.disabled = (page + 1) * pageSize >= matches.length;
    const start = page * pageSize;
    const end = Math.min(start + pageSize, matches.length);
    count.textContent = matches.length
      ? t('{start}–{end} of {total}', { start: start + 1, end, total: matches.length })
      : t('No matching books.');
    list.replaceChildren();
    for (const book of matches.slice(start, end)) {
      const row = document.createElement('li');
      const description = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = book.title;
      const details = document.createElement('div');
      details.textContent = [book.authors, book.series, book.tags].filter(Boolean).join(' · ');
      description.append(title, details);
      row.append(description);
      const action = button(row, book.hasEpub ? t('Import and read') : t('No EPUB'), () => run(() => openBook(book)));
      action.disabled = busy || !book.hasEpub || !library.canImport;
      list.append(row);
    }
  }

  async function openBook(book: CalibreBook) {
    if (!active || !book.hasEpub || !library.canImport) return;
    const mount = active.id;
    const importKey = `lode.ebook.calibre.import.${JSON.stringify([api.project, book.uuid ?? [mount, book.id]])}`;
    status.textContent = t('Opening {title}…', { title: book.title });
    const importBook = async () => {
      signal.throwIfAborted();
      const prior = load(importKey);
      if (prior && await files.stat(prior).then(() => true, () => false)) return prior;
      const bytes = await library.epub(mount, book.id, book.uuid);
      const parsed = await readBook(bytes, signal);
      await parsed.close();
      signal.throwIfAborted();
      const folder = await files.ensureFolder('Books/Calibre');
      signal.throwIfAborted();
      const title = book.title.replace(/[\\/]/g, '_').trim().replace(/^[. ]+/, '') || 'Book';
      const path = await files.importFile(folder, new File([bytes], `${title}.epub`, { type: 'application/epub+zip' }));
      remember(importKey, path);
      return path;
    };
    const path = navigator.locks
      ? await navigator.locks.request(importKey, { signal }, importBook)
      : await importBook();
    signal.throwIfAborted();
    status.textContent = t('Project copy: {path}', { path });
    if (!await api.workspace.openFile(path)) {
      throw new Error(t('The book is in the project at {path}. Open it from the file tree.', { path }));
    }
  }

  draw();
  const saved = load(key);
  if (saved) run(async () => {
    const mount = (await mounts.list()).find((entry) => entry.id === saved && entry.access === 'read');
    if (mount && !signal.aborted) await connect(mount);
  });
}
