import type { TrustedPluginDesktop } from '@lode/plugin-sdk';
import { exportToBlob, getNonDeletedElements } from '@excalidraw/excalidraw';
import { basename, drawingTarget, fileTarget, resolveDrawing, resolveProjectPath } from './paths.ts';
import { drawingImageLinks, isDrawing, isDrawingNote, maxDrawingBytes, readDrawing } from './scene.ts';
import './style.css';

const viewId = 'drawing';
const embedSelector = '[data-kind="wiki-embed"][data-target], [data-kind="image"][data-target]';
const localImageTypes = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'], ['webp', 'image/webp'], ['avif', 'image/avif'], ['bmp', 'image/bmp'],
]);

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

  async function image(path: string, signal: AbortSignal, thumbnail: boolean) {
    const file = await files.stat(path);
    if (file.size > maxDrawingBytes) throw new Error('This drawing exceeds the 12 MiB preview limit.');
    const bytes = await files.read(file, maxDrawingBytes, signal);
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const drawing = readDrawing(path, source);
    const elements = getNonDeletedElements(drawing.elements);
    if (!elements.length) return;
    signal.throwIfAborted();
    const localImages: string[] = [];
    try {
      if (isDrawingNote(path)) {
        const referenced = new Set(elements.flatMap((element) => element.type === 'image' && element.fileId ? [String(element.fileId)] : []));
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
            const url = URL.createObjectURL(new Blob([data], { type: mimeType }));
            localImages.push(url);
            drawing.files[id] = { id, dataURL: url, mimeType, created: 0 } as typeof drawing.files[string];
          } catch { signal.throwIfAborted(); }
        }
      }
      signal.throwIfAborted();
      return await exportToBlob({
        elements,
        appState: {
          viewBackgroundColor: drawing.appState.viewBackgroundColor,
          exportBackground: true,
          exportWithDarkMode: drawing.appState.theme === 'dark',
          exportEmbedScene: false,
        },
        files: drawing.files,
        // Leave room for a high-DPI preview, while bounding the browser's canvas allocation.
        getDimensions(width: number, height: number) {
          const scale = Math.min(2, (thumbnail ? 1600 : 4096) / Math.max(width, height));
          return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
        },
        mimeType: 'image/png',
      });
    } finally {
      for (const url of localImages) URL.revokeObjectURL(url);
    }
  }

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
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    status.textContent = 'Loading drawing…';
    root.append(status);
    let url: string | undefined;
    let active = true;
    void image(path, signal, !!thumbnail).then((blob) => {
      if (!active || signal.aborted) return;
      if (!blob) { status.textContent = 'Empty drawing'; return; }
      const preview = document.createElement('img');
      preview.alt = thumbnail ? '' : basename(path);
      preview.decoding = 'async';
      if (thumbnail?.width) preview.style.width = `${thumbnail.width}px`;
      url = URL.createObjectURL(blob);
      preview.src = url;
      if (!thumbnail) { status.replaceWith(preview); return; }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'lode-excalidraw-open';
      button.setAttribute('aria-label', `Open drawing ${thumbnail.label}`);
      button.append(preview);
      button.onclick = () => void open(path).catch((error) => {
        if (active && !signal.aborted) button.replaceWith(errorMessage(document, error));
      });
      status.replaceWith(button);
    }).catch((error) => {
      if (active && !signal.aborted) status.replaceWith(errorMessage(document, error));
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }

  function mountDrawing(root: HTMLElement, path: string, signal: AbortSignal) {
    const preview = root.ownerDocument.createElement('div');
    preview.className = 'lode-excalidraw-view';
    root.append(preview);
    const cleanup = mountPreview(preview, path, signal);
    return () => { cleanup(); preview.remove(); };
  }

  api.workspace.registerFileViewer('excalidraw', (root, { path, signal }) => mountDrawing(root, path, signal));
  api.workspace.registerViewType(viewId, {
    title: 'Excalidraw',
    create(view) {
      const path = view.getState().data;
      if (typeof path !== 'string' || !isDrawingNote(path)) throw new Error('Choose an Obsidian Excalidraw drawing note.');
      view.setTitle(basename(path).replace(/\.excalidraw\.md$/i, ''));
      return { mount: (root, signal) => mountDrawing(root, path, signal) };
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
  api.menus.register('open-drawing', 'file-tree', (context) => context.path && isDrawingNote(context.path)
    ? [{ label: 'Open as Excalidraw drawing', run: () => open(context.path!, context.pane) }] : []);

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
  const message = document.createElement('span');
  message.setAttribute('role', 'status');
  message.textContent = error instanceof SyntaxError ? 'This drawing has invalid JSON.'
    : error instanceof Error ? error.message : 'Could not display this drawing.';
  return message;
}
