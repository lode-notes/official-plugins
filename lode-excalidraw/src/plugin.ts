import type { TrustedPluginDesktop } from '@lode/plugin-sdk';
import { exportToBlob, getNonDeletedElements } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { action, copyEmbed, drawingEditors, message, type PngOptions } from './editor.ts';
import { sceneFile } from './drawing-file.ts';
import { basename, drawingTarget, fileTarget, folderOf, resolveDrawing, resolveProjectPath } from './paths.ts';
import { type Drawing, drawingImageLinks, isDrawing, isDrawingNote, maxDrawingBytes, readDrawing, writeDrawing } from './scene.ts';
import './style.css';

const viewId = 'drawing';
const embedSelector = '[data-kind="wiki-embed"][data-target], [data-kind="image"][data-target]';
const localImageTypes = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'], ['webp', 'image/webp'], ['avif', 'image/avif'], ['bmp', 'image/bmp'],
]);
const stem = (path: string) => basename(path).replace(/\.excalidraw(?:\.md)?$/i, '');
const empty = '{"type":"excalidraw","version":2,"elements":[],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}\n';

async function pngImage(drawing: Drawing, thumbnail = false, options?: PngOptions) {
  const elements = getNonDeletedElements(drawing.elements);
  if (!elements.length) return;
  return exportToBlob({
    elements,
    appState: {
      viewBackgroundColor: drawing.appState.viewBackgroundColor,
      exportBackground: !options?.transparent,
      exportWithDarkMode: drawing.appState.theme === 'dark',
      exportEmbedScene: options?.editable ?? false,
    },
    files: drawing.files,
    // Bound the browser's canvas allocation while allowing high-DPI output.
    getDimensions(width: number, height: number) {
      const scale = Math.min(2, (thumbnail ? 1600 : 4096) / Math.max(width, height));
      return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
    },
    mimeType: 'image/png',
  });
}

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function activate(api: TrustedPluginDesktop) {
  const { notes } = api;
  if (!api.projectFiles?.attachmentPaths || !notes) throw new Error('Update Lode to use Excalidraw.');
  const attachments = api.projectFiles.attachmentPaths;
  const files = api.projectFiles;

  let notePaths: readonly string[] = [];
  try {
    api.onDispose(notes.watchIndex(({ notes: indexed }) => {
      notePaths = indexed.map(({ path }) => path).filter(isDrawingNote);
    }));
  } catch { /* Plain drawings can still open with attachment access alone. */ }
  const drawingPaths = () => [...notePaths, ...attachments().filter(isDrawing)];

  async function read(path: string, signal: AbortSignal) {
    const file = await files.stat(path);
    if (file.size > maxDrawingBytes) throw new Error('This drawing exceeds the 12 MiB file limit.');
    const bytes = await files.read(file, maxDrawingBytes, signal);
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const drawing = readDrawing(path, source);
    if (isDrawingNote(path)) {
      const referenced = new Set(getNonDeletedElements(drawing.elements)
        .flatMap((element) => element.type === 'image' && element.fileId ? [String(element.fileId)] : []));
      const links = drawingImageLinks(source).filter(({ id }) => referenced.has(id) && !drawing.files[id]);
      const paths = links.length ? attachments() : [];
      let remaining = maxDrawingBytes;
      for (const { id, path: target } of links) {
        const name = fileTarget(target, true);
        const resolved = name && resolveProjectPath(paths, path, name, true);
        const mimeType = resolved && localImageTypes.get(resolved.split('.').at(-1)?.toLowerCase() ?? '');
        if (!resolved || !mimeType || drawing.files[id]) continue;
        try {
          const attachment = await files.stat(resolved);
          if (attachment.size > remaining) continue;
          const data = await files.read(attachment, remaining, signal);
          remaining -= data.length;
          const url = await dataUrl(new Blob([data], { type: mimeType }));
          drawing.files[id] = { id, dataURL: url, mimeType, created: 0 } as typeof drawing.files[string];
        } catch { signal.throwIfAborted(); }
      }
    }
    signal.throwIfAborted();
    return { file, bytes, drawing };
  }

  const previews = new Map<string, Set<() => void>>();
  const mountEditor = drawingEditors({
    api, read,
    copy: (path, json) => files.importFile(folderOf(path), sceneFile(json, `${stem(path)} copy.excalidraw`)),
    async png(path, drawing, options) {
      const blob = await pngImage(drawing, false, options);
      if (!blob) throw new Error('Draw something before exporting.');
      const suffix = options.transparent ? '-transparent' : '';
      return files.importFile(folderOf(path), new File([blob], `${stem(path)}${suffix}.png`, { type: 'image/png' }));
    },
    saved(path) { previews.get(path)?.forEach((render) => render()); },
  });

  async function open(path: string, pane?: number) {
    if (!isDrawingNote(path)) {
      if (!await api.workspace.openFile(path, pane)) throw new Error('Could not open this drawing.');
      return;
    }
    const existing = api.workspace.getViews(viewId).find((view) => view.getState().data === path);
    if (existing) await existing.focus();
    else if (!await api.workspace.createView(viewId, { pane, state: path })) throw new Error('Could not open this drawing.');
  }

  function mountPreview(root: HTMLElement, path: string, signal: AbortSignal, thumbnail?: { label: string; width?: string }) {
    const document = root.ownerDocument;
    let url: string | undefined;
    let work: AbortController | undefined;
    const abort = () => work?.abort();
    signal.addEventListener('abort', abort, { once: true });
    const render = () => {
      abort();
      if (signal.aborted) return;
      work = new AbortController();
      const live = work.signal;
      if (!root.firstChild) {
        const status = errorMessage(document, 'Loading drawing…');
        root.append(status);
      }
      void read(path, live).then(({ drawing }) => pngImage(drawing, !!thumbnail)).then((blob) => {
        if (live.aborted) return;
        if (url) URL.revokeObjectURL(url);
        url = blob ? URL.createObjectURL(blob) : undefined;
        if (!thumbnail && !url) { root.replaceChildren(errorMessage(document, 'Empty drawing')); return; }
        const preview = document.createElement('img');
        preview.alt = thumbnail ? '' : basename(path);
        preview.decoding = 'async';
        if (thumbnail?.width) preview.style.width = `${thumbnail.width}px`;
        if (url) preview.src = url;
        if (!thumbnail) { root.replaceChildren(preview); return; }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lode-excalidraw-open';
        button.setAttribute('aria-label', `Open drawing ${thumbnail.label}`);
        button.append(url ? preview : document.createTextNode(`Empty drawing · ${thumbnail.label}`));
        button.onclick = () => void open(path).catch((error) => {
          if (!live.aborted) button.replaceWith(errorMessage(document, error));
        });
        root.replaceChildren(button);
      }).catch((error) => {
        if (!live.aborted) root.replaceChildren(errorMessage(document, error));
      });
    };
    const listeners = previews.get(path) ?? new Set();
    listeners.add(render);
    previews.set(path, listeners);
    render();
    return () => {
      signal.removeEventListener('abort', abort);
      abort();
      listeners.delete(render);
      if (!listeners.size) previews.delete(path);
      if (url) URL.revokeObjectURL(url);
    };
  }

  function mountNote(root: HTMLElement, path: string, signal: AbortSignal) {
    const document = root.ownerDocument;
    const preview = document.createElement('div');
    preview.className = 'lode-excalidraw-view';
    const toolbar = document.createElement('div');
    toolbar.className = 'lode-excalidraw-actions';
    const status = errorMessage(document, 'Obsidian drawing note');
    const copy = action(toolbar, 'Create editable copy', () => void (async () => {
      copy.disabled = true;
      status.textContent = 'Creating copy…';
      try {
        const { drawing } = await read(path, signal);
        const { elements, appState, files: images } = drawing;
        const copyPath = await files.importFile(folderOf(path), sceneFile(writeDrawing(JSON.stringify({
          type: 'excalidraw', version: 2, elements: getNonDeletedElements(elements), appState, files: images,
        }), drawing.original), `${stem(path)}.excalidraw`));
        if (!signal.aborted) {
          status.textContent = `Created ${basename(copyPath)}`;
          await open(copyPath);
        }
      } catch (error) {
        if (!signal.aborted) status.textContent = message(error);
      } finally { copy.disabled = false; }
    })());
    action(toolbar, 'Copy embed link', () => {
      void copyEmbed(document, path).then(() => { status.textContent = 'Embed link copied'; })
        .catch((error) => { status.textContent = message(error); });
    });
    toolbar.append(status);
    const panel = document.createElement('div');
    panel.className = 'lode-excalidraw-note';
    panel.append(toolbar, preview);
    root.append(panel);
    const cleanup = mountPreview(preview, path, signal);
    return () => { cleanup(); panel.remove(); };
  }

  async function createDrawing(folder: string, pane?: number) {
    const path = await api.dialogs.open({
      title: 'New Excalidraw drawing',
      mount(container, { close, signal }) {
        const document = container.ownerDocument;
        const form = document.createElement('form');
        form.className = 'lode-excalidraw-create';
        const label = document.createElement('label');
        label.textContent = 'Drawing name';
        const input = document.createElement('input');
        input.value = 'Untitled drawing';
        input.required = true;
        label.append(input);
        const status = errorMessage(document, folder ? `Folder: ${folder}` : 'Project folder');
        const buttons = document.createElement('div');
        buttons.className = 'lode-excalidraw-actions';
        action(buttons, 'Cancel', () => close());
        const create = document.createElement('button');
        create.type = 'submit';
        create.textContent = 'Create drawing';
        buttons.append(create);
        form.append(label, status, buttons);
        container.append(form);
        form.onsubmit = (event) => {
          event.preventDefault();
          if (create.disabled) return;
          const name = input.value.trim().replace(/\.excalidraw$/i, '').trim();
          if (!name || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /^[. ]+$/.test(name)) {
            status.textContent = 'Enter a valid drawing name without folder separators.';
            return;
          }
          create.disabled = true;
          void files.importFile(folder, sceneFile(empty, `${name}.excalidraw`)).then((created) => {
            if (!signal.aborted) close(created);
          }).catch((error) => {
            if (signal.aborted) return;
            status.textContent = message(error);
            create.disabled = false;
          });
        };
        input.focus();
        input.select();
      },
    });
    if (typeof path === 'string') await open(path, pane);
  }

  api.workspace.registerFileViewer('excalidraw', (root, { path, signal }) => mountEditor(root, path, signal));
  api.workspace.registerViewType(viewId, {
    title: 'Excalidraw',
    create(view) {
      const path = view.getState().data;
      if (typeof path !== 'string' || !isDrawingNote(path)) throw new Error('Choose an Obsidian Excalidraw drawing note.');
      view.setTitle(basename(path).replace(/\.excalidraw\.md$/i, ''));
      return { mount: (root, signal) => mountNote(root, path, signal) };
    },
  });
  api.commands.register('open-drawing', {
    title: 'Open Excalidraw drawing',
    keywords: 'whiteboard sketch diagram',
    async run({ path, pane }) {
      const selected = path && isDrawing(path) ? path : await api.dialogs.suggest({
        title: 'Open Excalidraw drawing',
        items: drawingPaths().sort().map((id) => ({ id, label: basename(id), detail: id })),
      });
      if (selected) await open(selected, pane);
    },
  });
  api.commands.register('new-drawing', {
    title: 'New Excalidraw drawing',
    keywords: 'create whiteboard sketch diagram',
    run: ({ path, kind, pane }) => createDrawing(kind === 'folder' ? path ?? '' : folderOf(path ?? ''), pane),
  });
  api.menus.register('drawing-actions', 'file-tree', ({ path, kind, pane }) => {
    if (kind === 'folder') return [{ label: 'New Excalidraw drawing', run: () => createDrawing(path ?? '', pane) }];
    if (path && isDrawingNote(path)) return [{ label: 'Open as Excalidraw drawing', run: () => open(path, pane) }];
    return [];
  });

  for (const surface of ['reading', 'live-preview'] as const) {
    api.markdown.registerRenderHook(surface, (root, { path, signal }) => {
      const scope = root.closest('[data-embed-path]');
      const editor = surface === 'live-preview' ? root.closest<HTMLElement>('.cm-editor') : null;
      const measure = () => { if (editor) api.codeMirror.view.EditorView.findFromDOM(editor)?.requestMeasure(); };
      const cleanups: (() => void)[] = [];
      let paths: readonly string[] | undefined;
      for (const fallback of root.querySelectorAll<HTMLElement>(embedSelector)) {
        if (fallback.closest('[data-embed-path]') !== scope || cleanups.length >= 12) continue;
        const kind = fallback.dataset.kind!;
        const wiki = kind === 'wiki-embed';
        const target = drawingTarget(fallback.dataset.target ?? '', wiki);
        if (!target) continue;
        if (!paths) {
          try { paths = drawingPaths(); }
          catch { return; } // Leave the normal Markdown link visible without attachment access.
        }
        const drawing = resolveDrawing(paths, path, target, wiki);
        if (!drawing) continue;

        const output = root.ownerDocument.createElement('span');
        output.className = 'lode-excalidraw-embed';
        const label = fallback.textContent?.trim();
        const width = wiki ? /^(\d{1,4})(?:x\d{1,4})?$/.exec(label ?? '')?.[1] : undefined;
        fallback.dataset.kind = 'excalidraw-embed';
        fallback.hidden = true;
        fallback.after(output);
        if (editor) output.addEventListener('load', measure, { capture: true, signal });
        const cleanup = mountPreview(output, drawing, signal, { label: width ? basename(drawing) : label || basename(drawing), width });
        cleanups.push(() => {
          cleanup();
          output.remove();
          fallback.dataset.kind = kind;
          fallback.hidden = false;
        });
      }
      if (cleanups.length) return () => { cleanups.forEach((cleanup) => cleanup()); measure(); };
    });
  }
}

function errorMessage(document: Document, error: unknown) {
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  status.textContent = message(error);
  return status;
}
