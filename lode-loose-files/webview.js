import DOMPurify from 'dompurify';
import { Marked } from 'marked';

const limit = 2 * 1024 * 1024;
const rememberKey = 'lode-tools.loose-files.skip-edit-confirmation';
const supported = /\.(?:md|markdown|txt)$/i;
const markdown = /\.(?:md|markdown)$/i;
const parser = new Marked({ renderer: { html: () => '', image: () => '' } });

export function decode(bytes) {
  if (bytes.byteLength > limit) throw new Error('Choose a file no larger than 2 MiB.');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (text.includes('\0')) throw new Error('Choose a UTF-8 Markdown or plain-text file.');
  return text;
}

export function editorText(raw) {
  return raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
}

export function diskText(draft, original) {
  const bom = original.startsWith('\ufeff') ? '\ufeff' : '';
  const newline = original.includes('\r\n') ? '\r\n' : original.includes('\r') && !original.includes('\n') ? '\r' : '\n';
  return bom + draft.replaceAll('\n', newline);
}

export async function saveOriginal(source, previous, draft, signal) {
  const bytes = new TextEncoder().encode(diskText(draft, previous));
  const next = decode(bytes);
  const current = decode(await source.read());
  if (current !== previous) throw new Error('The original changed on disk. Copy your draft before closing and reopening the file.');
  signal.throwIfAborted();
  await source.write(bytes);
  return next;
}

export async function importCopy(project, folder, name, text) {
  const filename = markdown.test(name) ? name.replace(markdown, '.md') : name;
  return project.importFile(folder.trim(), new File([text], filename));
}

function mountViewer(api, root, { signal }) {
  const doc = api.document;
  const win = doc.defaultView;
  let source;
  let mounted;
  let original = '';
  let editing = false;
  let busy = false;

  function element(tag, text = '') {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  }

  function button(text, action) {
    const control = element('button', text);
    control.type = 'button';
    control.className = 'secondary';
    control.onclick = action;
    return control;
  }

  function label(text, control) {
    const wrapper = element('label', text);
    wrapper.append(control);
    return wrapper;
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    refresh();
    status.textContent = '';
    try { await action(); }
    catch (error) { if (!signal.aborted && error?.name !== 'AbortError') status.textContent = error?.message ?? String(error); }
    finally { busy = false; refresh(); }
  }

  function discard() {
    return !editing || editor.value === editorText(original) || win.confirm('Discard the unsaved changes to this file?');
  }

  function renderFile() {
    heading.textContent = source ? `${source.name} — ${editing ? 'Editing original' : 'Read-only'}` : 'Choose a file outside the project';
    preview.replaceChildren();
    if (source && !editing) {
      if (markdown.test(source.name)) {
        preview.innerHTML = DOMPurify.sanitize(parser.parse(editorText(original), { async: false }), {
          USE_PROFILES: { html: true },
          FORBID_TAGS: ['a', 'audio', 'button', 'form', 'img', 'input', 'source', 'style', 'video'],
          FORBID_ATTR: ['class', 'href', 'id', 'name', 'src', 'srcset', 'style'],
          ALLOW_DATA_ATTR: false,
        });
      } else preview.append(element('pre', editorText(original)));
    }
  }

  async function load(next) {
    if (!supported.test(next.name)) throw new Error('Choose a .md, .markdown, or .txt file.');
    const text = decode(await next.read());
    if (signal.aborted) return;
    source = next;
    original = text;
    editing = false;
    confirmEdit.hidden = true;
    remember.checked = false;
    editor.value = editorText(text);
    renderFile();
  }

  async function readFile(file) {
    if (file.size > limit) throw new Error('Choose a file no larger than 2 MiB.');
    return file.arrayBuffer();
  }

  const picker = element('input');
  picker.type = 'file';
  picker.accept = '.md,.markdown,.txt';
  picker.hidden = true;
  async function previewFile(file) {
    if (file && discard()) await load({ name: file.name, read: () => readFile(file) });
  }
  picker.onchange = () => void run(async () => {
    const file = picker.files[0];
    picker.value = '';
    await previewFile(file);
  });

  const open = button('Open loose file', () => {
    if (!win.showOpenFilePicker) { picker.click(); return; }
    void run(async () => {
      if (!discard()) return;
      let handle;
      try {
        [handle] = await win.showOpenFilePicker({
          types: [{ description: 'Markdown and plain text', accept: { 'text/plain': ['.md', '.markdown', '.txt'] } }],
        });
      } catch (error) {
        if (error?.name === 'AbortError') return;
        status.textContent = 'Use the file picker to preview, or choose the containing folder to edit.';
        picker.click();
        return;
      }
      await load({
        name: handle.name,
        read: async () => readFile(await handle.getFile()),
        authorize: () => handle.requestPermission({ mode: 'readwrite' }),
        write: async (bytes) => {
          const stream = await handle.createWritable();
          try { await stream.write(bytes); await stream.close(); }
          catch (error) { await stream.abort().catch(() => {}); throw error; }
        },
      });
    });
  });

  const names = element('select');
  names.setAttribute('aria-label', 'File in selected folder');
  const browse = button('Choose containing folder', () => void run(async () => {
    if (!discard()) return;
    const next = await api.files.mount();
    if (!next) return;
    if (signal.aborted) { next.close(); return; }
    let files;
    try { files = (await next.list()).filter(({ name, kind }) => kind === 'file' && supported.test(name)); }
    catch (error) { next.close(); throw error; }
    if (signal.aborted) { next.close(); return; }
    mounted?.close();
    if (source?.mount) { source = undefined; editing = false; renderFile(); }
    mounted = next;
    names.replaceChildren(...files.map(({ name }) => {
      const option = element('option', name);
      option.value = name;
      return option;
    }));
    if (!files.length) status.textContent = 'There are no Markdown or plain-text files in this folder.';
  }));
  const openSelected = button('Open selected file', () => void run(async () => {
    if (!mounted || !names.value || !discard()) return;
    const folder = mounted;
    const name = names.value;
    await load({ name, mount: folder, read: () => folder.read(name), write: (bytes) => folder.write(name, bytes) });
  }));

  const heading = element('h3', 'Choose a file outside the project');
  const preview = element('article');
  preview.className = 'loose-files-preview markdown-body';
  const editor = element('textarea');
  editor.className = 'loose-files-editor';
  editor.setAttribute('aria-label', 'File contents');
  editor.dir = 'auto';
  const confirmEdit = element('fieldset');
  const remember = element('input');
  remember.type = 'checkbox';
  const enable = () => void run(async () => {
    if (source.authorize && await source.authorize() !== 'granted') throw new Error('Write access was not granted.');
    if (signal.aborted) return;
    if (remember.checked) win.localStorage.setItem(rememberKey, 'true');
    remember.checked = false;
    confirmEdit.hidden = true;
    editing = true;
    renderFile();
  });
  confirmEdit.hidden = true;
  confirmEdit.append(element('legend', 'Edit the original file?'), label('Do not ask again', remember),
    button('Enable editing', enable), button('Cancel', () => { confirmEdit.hidden = true; remember.checked = false; }));
  const edit = button('Edit original', () => {
    if (win.localStorage.getItem(rememberKey) === 'true') enable();
    else confirmEdit.hidden = false;
  });
  const reset = button('Ask before editing again', () => { win.localStorage.removeItem(rememberKey); refresh(); });
  const save = button('Save original', () => void run(async () => {
    original = await saveOriginal(source, original, editor.value, signal);
    editor.value = editorText(original);
    status.textContent = 'Saved to the original file.';
  }));
  editor.oninput = () => refresh();
  editor.onkeydown = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!save.disabled) save.click();
    }
  };
  const folder = element('input');
  folder.placeholder = 'Project root';
  const status = element('p');
  status.setAttribute('role', 'status');
  const copy = button('Import into project', () => void run(async () => {
    const path = await importCopy(api.projectFiles, folder.value, source.name, original);
    status.textContent = `Imported a copy to ${path}.`;
  }));
  const destination = label('Destination folder (project-relative)', folder);
  const top = element('div');
  top.className = 'loose-files-actions';
  top.append(open, browse, names, openSelected);
  const actions = element('div');
  actions.className = top.className;
  actions.append(edit, save, reset, destination, copy);

  function refresh() {
    open.disabled = browse.disabled = names.disabled = busy;
    names.hidden = openSelected.hidden = !mounted;
    openSelected.disabled = busy || !names.value;
    editor.hidden = !editing;
    editor.readOnly = busy;
    preview.hidden = editing || !source;
    if (!source?.write || editing) confirmEdit.hidden = true;
    confirmEdit.disabled = busy;
    edit.hidden = !source?.write || editing;
    edit.disabled = busy;
    save.hidden = !editing;
    save.disabled = busy || editor.value === editorText(original);
    reset.hidden = win.localStorage.getItem(rememberKey) !== 'true';
    destination.hidden = copy.hidden = !source || !api.projectFiles;
    copy.disabled = busy;
  }

  root.classList.add('loose-files');
  const drop = element('p', 'You can also drop one Markdown or text file here to preview it.');
  drop.className = 'loose-files-drop';
  drop.ondragover = (event) => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  };
  drop.ondrop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const files = event.dataTransfer?.files;
    if (files?.length === 1) void run(() => previewFile(files[0]));
  };
  root.append(top, picker, drop, heading, preview, editor, confirmEdit, actions, status);
  refresh();
  return () => mounted?.close();
}

export function activate(api) {
  if (api.platform !== 'desktop') return;
  const removeStyle = api.addStyle(`
    .loose-files [hidden] { display: none !important; }
    .loose-files-actions { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; margin-block: .5rem; }
    .loose-files-drop { padding: .5rem; border: 1px dashed var(--line); }
    .loose-files-preview { max-height: 45vh; overflow: auto; }
    .loose-files-preview pre { white-space: pre-wrap; overflow-wrap: anywhere; }
    .loose-files-editor { width: 100%; min-height: 18rem; font-family: monospace; }
  `);
  const removeCommand = api.commands.register('open', {
    title: 'Open loose file', keywords: 'standalone readme markdown txt import external',
    run: async () => { await api.dialogs.open({ title: 'Loose Files', mount: (root, context) => mountViewer(api, root, context) }); },
  });
  return () => { removeCommand(); removeStyle(); };
}
