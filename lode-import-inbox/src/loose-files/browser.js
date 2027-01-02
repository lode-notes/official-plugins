import { t } from '../translate.js';
const pageSize = 100;
const previewLimit = 256 * 1024;
const imageTypes = new Map([
  ['png', 'image/png'], ['jpeg', 'image/jpeg'], ['jpg', 'image/jpeg'],
  ['gif', 'image/gif'], ['webp', 'image/webp'], ['bmp', 'image/bmp'], ['avif', 'image/avif'],
]);

const sameLocation = (left, right) => left?.id === right?.id && left?.folder === right?.folder;
const join = (parent, child) => parent && child ? `${parent}/${child}` : parent || child;

export function mountBrowser(root, { api, signal, history, preferences, save }) {
  const document = root.ownerDocument;
  const mounts = api.files.mounts;
  const current = () => history.entries[history.index];
  let grants = [];
  let offset = 0;
  let busy = false;
  let previewUrl;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(label, action) {
    const node = element('button', label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  const panel = element('section', undefined, 'lode-loose-files');
  panel.setAttribute('aria-label', t('Loose Files'));
  const toolbar = element('div', undefined, 'loose-files-toolbar');
  const heading = element('h2', t('Saved folders'));
  heading.tabIndex = -1;
  const pins = element('nav', undefined, 'loose-files-pins');
  pins.setAttribute('aria-label', t('Pinned locations'));
  const preview = element('section', undefined, 'loose-files-preview');
  preview.hidden = true;
  const status = element('p', undefined, 'loose-files-status');
  status.setAttribute('role', 'status');
  const list = element('ul', undefined, 'loose-files-list');
  const back = button(t('Back'), () => run(() => go(history.index - 1)));
  const forward = button(t('Forward'), () => run(() => go(history.index + 1)));
  const up = button(t('Up'), () => run(() => {
    const { id, folder } = current();
    return navigate(folder ? { id, folder: folder.split('/').slice(0, -1).join('/') } : null);
  }));
  const choose = button(t('Choose folder…'), () => run(async () => {
    const grant = await mounts.request('read');
    if (!grant || signal.aborted) return;
    await refreshGrants();
    if (!signal.aborted) await navigate({ id: grant.id, folder: '' });
  }));
  const refresh = button(t('Refresh'), () => run(async () => {
    await refreshGrants();
    if (!signal.aborted) await load();
  }));
  const pin = button(t('Pin location'), togglePin);
  const more = button(t('Load more'), () => run(() => loadPage()));
  more.hidden = true;
  toolbar.append(back, forward, up, choose, refresh, pin);
  panel.append(toolbar, pins, heading, status, preview, list, more);
  root.append(panel);

  async function run(action) {
    if (busy || signal.aborted) return;
    busy = true;
    status.textContent = '';
    list.setAttribute('aria-busy', 'true');
    try { await action(); }
    catch (error) {
      if (!signal.aborted) status.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      busy = false;
      list.setAttribute('aria-busy', 'false');
    }
  }

  function closePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    preview.replaceChildren();
    preview.hidden = true;
  }

  const label = ({ id, folder }) => join(grants.find((entry) => entry.id === id)?.name ?? t('Unavailable folder'), folder);
  const isPinned = () => preferences.pins.some((location) => sameLocation(location, current()));

  function renderNavigation() {
    const location = current();
    heading.textContent = location ? label(location) : t('Saved folders');
    back.disabled = history.index === 0;
    forward.disabled = history.index === history.entries.length - 1;
    up.disabled = !location;
    pin.disabled = !location;
    pin.textContent = isPinned() ? t('Unpin location') : t('Pin location');
    pins.replaceChildren(...preferences.pins.map((entry) =>
      button(label(entry), () => run(() => navigate(entry)))));
    pins.hidden = !preferences.pins.length;
  }

  function togglePin() {
    if (busy || !current() || signal.aborted) return;
    if (isPinned()) preferences.pins = preferences.pins.filter((location) => !sameLocation(location, current()));
    else preferences.pins.push(current());
    save();
    renderNavigation();
  }

  async function go(index) {
    if (index < 0 || index >= history.entries.length) return;
    history.index = index;
    preferences.location = current();
    save();
    await load();
  }

  function navigate(location) {
    if (sameLocation(location, current())) return load();
    history.entries.splice(history.index + 1, history.entries.length, location);
    return go(history.index + 1);
  }

  async function refreshGrants() {
    grants = (await mounts.list()).filter(({ access }) => access === 'read');
  }

  async function withMount(id, action) {
    const handle = await mounts.open(id);
    try {
      signal.throwIfAborted();
      return await action(handle);
    } finally { handle.close(); }
  }

  const folderRow = (name, location) => {
    const row = element('li');
    const child = button(name, () => run(async () => {
      try { await navigate(location); }
      finally { if (!signal.aborted) heading.focus(); }
    }));
    child.setAttribute('aria-label', t('Open folder {name}', { name }));
    row.append(child);
    return row;
  };

  function entryRow(location, { name, kind }) {
    const path = join(location.folder, name);
    if (kind === 'folder') return folderRow(name, { id: location.id, folder: path });
    const row = element('li');
    const open = button(t('Open'), () => run(() => openFile(location.id, path, name)));
    open.setAttribute('aria-label', t('Open {name}', { name }));
    const copy = button(t('Import a Copy'), () => run(() => importCopy(location.id, path, name)));
    copy.setAttribute('aria-label', t('Import a copy of {name}', { name }));
    copy.title = t('Copy into the project root');
    copy.disabled = !api.projectFiles;
    row.append(element('span', name, 'loose-files-name'), open, copy);
    return row;
  }

  async function loadPage() {
    const location = current();
    const entries = await withMount(location.id, (handle) => handle.list(location.folder, offset, pageSize));
    if (signal.aborted) return;
    list.append(...entries.map((entry) => entryRow(location, entry)));
    more.hidden = entries.length < pageSize;
    if (!offset && !entries.length) status.textContent = t('This folder is empty.');
    offset += entries.length;
  }

  function load() {
    closePreview();
    renderNavigation();
    list.replaceChildren();
    offset = 0;
    more.hidden = true;
    if (current()) return loadPage();
    list.append(...grants.map(({ id, name }) => folderRow(name, { id, folder: '' })));
    if (!grants.length) status.textContent = t('Choose a folder to browse beside this project.');
  }

  async function openFile(id, path, name) {
    closePreview();
    const bytes = await withMount(id, (handle) => handle.read(path));
    if (signal.aborted) return;
    const mime = imageTypes.get(name.split('.').at(-1).toLowerCase());
    const title = element('h3', name);
    const close = button(t('Close preview'), closePreview);
    preview.append(title, close);
    if (mime) {
      const image = element('img');
      image.alt = name;
      previewUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
      image.src = previewUrl;
      image.addEventListener('error', () => image.replaceWith(element('p', t('This image could not be opened.'))));
      preview.append(image);
    } else {
      const text = previewText(bytes);
      preview.append(text === null ? element('p', t('No preview for this file type. You can still import a copy.'))
        : element('pre', text));
    }
    preview.hidden = false;
    close.focus();
  }

  async function importCopy(id, path, name) {
    const bytes = await withMount(id, (handle) => handle.read(path));
    signal.throwIfAborted();
    const imported = await api.projectFiles.importFile('', new File([bytes], name));
    if (!signal.aborted) status.textContent = t('Imported {path}', { path: imported });
  }

  renderNavigation();
  void run(async () => {
    await refreshGrants();
    if (!signal.aborted) await load();
  });
  return () => { closePreview(); panel.remove(); };
}

function previewText(bytes) {
  // Decode only a bounded prefix. Never mount external HTML or SVG as markup.
  const utf16 = (bytes[0] === 255 && bytes[1] === 254) ? 'utf-16le'
    : (bytes[0] === 254 && bytes[1] === 255) ? 'utf-16be' : 'utf-8';
  const truncated = bytes.length > previewLimit;
  try {
    const text = new TextDecoder(utf16, { fatal: true })
      .decode(bytes.subarray(0, previewLimit), { stream: truncated });
    if (/[\x00-\x08\x0b\x0e-\x1f]/u.test(text) || text.startsWith('%PDF-')) return null;
    return truncated ? `${text}\n\n[Preview truncated]` : text;
  } catch { return null; }
}
