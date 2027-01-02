import { t } from './translate.js';
async function entries(source, folder, signal) {
  const files = [];
  for (;;) {
    signal?.throwIfAborted();
    const page = await source.list(folder, files.length, 200);
    files.push(...page);
    if (page.length < 200) return files;
  }
}

async function markdownFiles(source, folder, signal) {
  const pending = [folder], paths = [];
  for (const path of pending) {
    for (const {name, kind} of await entries(source, path, signal)) {
      if (!name || name.startsWith('.') || /[\\/:\0]/.test(name)) throw new Error(t('Invalid library path: {path}', { path: name }));
      if (kind === 'folder') pending.push(path + '/' + name);
      else if (/\.md$/i.test(name)) paths.push(path + '/' + name);
      if (pending.length + paths.length > 2000) throw new Error(t('Too many library files.'));
    }
  }
  return paths;
}

const idPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
export function resolvePackages(packages, root) {
  const ordered = new Set(), stack = new Set();
  function visit(id) {
    if (ordered.has(id)) return;
    if (stack.has(id) || typeof id !== 'string' || !idPattern.test(id) ||
        !Object.hasOwn(packages, id) || !Array.isArray(packages[id])) {
      throw new Error(t('Missing, invalid or circular library dependency: {id}', { id }));
    }
    stack.add(id);
    packages[id].forEach(visit);
    stack.delete(id);
    ordered.add(id);
  }
  visit(root);
  return ordered;
}

async function fingerprint(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes)).join('.');
}

export async function install(notes, files, saved, persist) {
  const skipped = [];
  for (const [path, text] of files) {
    if (Object.hasOwn(saved, path)) {
      const current = await notes.read(path);
      if (current === text) continue;
      if (await fingerprint(current) !== saved[path]) { skipped.push(path); continue; }
      await notes.update(path, current, text);
    } else {
      await notes.create(path, text);
    }
    saved[path] = await fingerprint(text);
    persist();
  }
  return skipped;
}

export async function loadLibrary(source, signal, settings, root) {
  const files = await entries(source, '', signal);
  let remaining = 8 * 1024 * 1024;
  async function read(file) {
    const bytes = await source.read(file);
    remaining -= bytes.length;
    if (remaining < 0) throw new Error(t('Library exceeds 8 MiB.'));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  const find = path => files.some(file => file.name === path) && path;
  const config = find('library.json') ? JSON.parse(await read(find('library.json'))) : {};
  const packages = config.packages ?? {};
  const templates = Object.create(null);
  const markdown = new Map();
  const selected = root ? [...resolvePackages(packages, root)] : [];
  for (const folder of ['Templates', ...selected.map(id => 'Libraries/' + id)]) {
    if (folder === 'Templates' && !find(folder)) continue;
    const paths = await markdownFiles(source, folder, signal);
    if (!paths.length && folder !== 'Templates') throw new Error(t('Empty library: {folder}', { folder }));
    for (const path of paths) {
      const text = await read(path);
      if (folder === 'Templates') templates[path.slice(10)] = text;
      else markdown.set(path, text);
    }
  }
  const commands = settings['library-commands'] === false ? [] : config.commands ?? [];
  if (!Array.isArray(commands) || commands.some(c => typeof c?.title !== 'string' || !c.title.trim() ||
      !['insert', 'create'].includes(c.action) || typeof c.template !== 'string' || !Object.hasOwn(templates, c.template))) {
    throw new Error(t('Check template commands in library.json.'));
  }
  const defaults = settings['library-settings'] && find('settings.json') ? await read(find('settings.json')) : undefined;
  return { data: { templates, commands, settings: defaults }, packages, markdown };
}

export function activateLibrary(api) {
  const mounts = api.files?.mounts;
  if (api.platform !== 'desktop' || !mounts || !api.notes?.registerLibrary) return;
  const key = 'lode.shared-library.v1:' + api.project;
  let settings = api.settings ?? {}, clear, busy = false, error = '';
  const state = JSON.parse(localStorage.getItem(key) ?? '{}');
  const save = () => localStorage.setItem(key, JSON.stringify(state));
  api.onSettingsChange?.(values => { settings = values; });

  async function load(folder, root) {
    if (busy || !folder) return;
    busy = true;
    try {
      const source = await mounts.open(folder.id);
      let result;
      try {
        if (source.access !== 'read') throw new Error(t('Choose a read-only shared folder.'));
        result = await loadLibrary(source, api.signal, settings, root);
      }
      finally { source.close(); }
      api.signal.throwIfAborted();
      const remove = api.notes.registerLibrary(result.data);
      clear?.();
      clear = remove;
      if (state.folder?.id !== folder.id) state.files = {};
      state.folder = { id: folder.id, name: folder.name };
      state.packages = result.packages;
      save();
      if (root) {
        const skipped = await install(api.notes, result.markdown, state.files ??= {}, save);
        return skipped.length ? t('Kept local edits: {paths}', { paths: skipped.join(', ') }) : t('Notes installed or updated: {count}', { count: result.markdown.size });
      }
      return t('Templates loaded: {count}', { count: Object.keys(result.data.templates).length });
    } finally { busy = false; }
  }
  const startup = settings['library-start'] !== false && load(state.folder).catch(e => { error = e.message; });

  api.commands.register('shared-library', {
    title: t('Manage shared library'), keywords: 'templates commands settings dependencies install update',
    async run() {
      await startup;
      await api.dialogs.open({ title: t('Shared library'), mount(root) {
        const status = document.createElement('p');
        status.setAttribute('role', 'status');
        status.textContent = error;
        function draw() {
          root.replaceChildren();
          const add = (label, run) => {
            const button = document.createElement('button');
            button.textContent = label;
            button.disabled = busy;
            button.onclick = async () => {
              if (busy) return;
              root.inert = true;
              try { status.textContent = await run() ?? ''; error = ''; }
              catch (e) { status.textContent = e.message; }
              finally { root.inert = false; draw(); }
            };
            root.append(button, document.createElement('br'));
          };
          add(t('Choose shared folder'), async () => load(await mounts.request('read', { outsideProject: true })));
          if (state.folder) {
            add(t('Reload {name}', { name: state.folder.name }), () => load(state.folder));
            for (const id of Object.keys(state.packages ?? {})) {
              add(t('Install or update with dependencies · {id}', { id }), () => load(state.folder, id));
            }
            add(t('Disconnect folder'), () => { clear?.(); delete state.folder; save(); });
          }
          root.append(status);
        }
        draw();
      } });
    },
  });
}
