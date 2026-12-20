import type { TrustedPluginDesktop } from '@lode/plugin-sdk';
import { Excalidraw, MainMenu, serializeAsJSON } from '@excalidraw/excalidraw';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { type DrawingFile, replaceDrawing } from './drawing-file.ts';
import { basename, embedLink } from './paths.ts';
import { type Drawing, type DrawingDocument, writeDrawing } from './scene.ts';

type Loaded = DrawingFile & { drawing: DrawingDocument };
type Session = Loaded & { current: Drawing; key?: string; saved?: string; save?: Promise<void>; needsCopy?: boolean };
export type PngOptions = { transparent: boolean; editable: boolean };
type Host = {
  api: TrustedPluginDesktop;
  read(path: string, signal: AbortSignal): Promise<Loaded>;
  copy(path: string, json: string): Promise<string>;
  png(path: string, drawing: Drawing, options: PngOptions): Promise<string>;
  saved(path: string): void;
};

export function action(container: HTMLElement, label: string, run: () => void) {
  const button = container.ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.onclick = run;
  container.append(button);
  return button;
}

export function message(error: unknown) {
  return error instanceof SyntaxError ? 'This drawing has invalid JSON.'
    : error instanceof Error ? error.message : typeof error === 'string' ? error : 'Could not complete the drawing operation.';
}

export function copyEmbed(document: Document, path: string) {
  return document.defaultView!.navigator.clipboard.writeText(embedLink(path));
}

function serialize(drawing: Drawing, original?: DrawingDocument['original']) {
  const { elements, appState, files } = drawing;
  return writeDrawing(serializeAsJSON(elements, appState, files, 'local'), original, appState.theme);
}

async function pngOptions(api: TrustedPluginDesktop): Promise<PngOptions | undefined> {
  const result = await api.dialogs.open({
    title: 'Export PNG',
    mount(container, { close }) {
      const document = container.ownerDocument;
      const form = document.createElement('form');
      form.className = 'lode-excalidraw-export';
      const option = (text: string) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        label.append(input, text);
        form.append(label);
        return input;
      };
      const transparent = option('Transparent background');
      const editable = option('Include editable drawing data');
      const buttons = document.createElement('div');
      buttons.className = 'lode-excalidraw-actions';
      action(buttons, 'Cancel', () => close());
      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.textContent = 'Export';
      buttons.append(submit);
      form.append(buttons);
      form.onsubmit = (event) => {
        event.preventDefault();
        close({ transparent: transparent.checked, editable: editable.checked });
      };
      container.append(form);
    },
  });
  if (result && typeof result === 'object' && 'transparent' in result && 'editable' in result) {
    return { transparent: result.transparent === true, editable: result.editable === true };
  }
}

export function drawingEditors(host: Host) {
  const { api } = host;
  const mounted = new Set<string>();
  const drafts = new Map<string, Session>();

  function retain(session: Session) {
    const path = session.file.path;
    if (session.key !== session.saved || session.save) drafts.set(path, session);
    else if (drafts.get(path) === session) drafts.delete(path);
  }

  return function mount(root: HTMLElement, path: string, signal: AbortSignal) {
    const document = root.ownerDocument;
    const panel = document.createElement('section');
    panel.className = 'lode-excalidraw-editor';
    panel.setAttribute('aria-label', basename(path));
    const toolbar = document.createElement('div');
    toolbar.className = 'lode-excalidraw-actions';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    status.textContent = 'Loading drawing…';
    const canvas = document.createElement('div');
    canvas.className = 'lode-excalidraw-canvas';
    panel.append(toolbar, canvas);
    root.append(panel);
    let active = true;
    let ownsEditor = false;
    let react: Root | undefined;
    let engine: ExcalidrawImperativeAPI | undefined;
    let current: Session | undefined;
    let busy = false;
    let notice = '';

    const save = action(toolbar, 'Save drawing', () => void run('Saving…', async (session) => {
      if (session.key === session.saved) return 'Drawing saved';
      const snapshot = session.key;
      const json = serialize(session.current, session.drawing.original);
      session.save = (async () => {
        const saved = await replaceDrawing(api.projectFiles, session, json, api.signal);
        session.file = saved.file;
        session.bytes = saved.bytes;
        session.saved = snapshot;
        host.saved(path);
      })();
      retain(session);
      try { await session.save; }
      finally { session.save = undefined; retain(session); }
      return 'Drawing saved';
    }));
    const copy = action(toolbar, 'Save a copy', () => void run('Saving copy…', async (session) => {
      const saved = await host.copy(path, serialize(session.current, session.drawing.original));
      return `Saved ${basename(saved)}`;
    }));
    const png = action(toolbar, 'Export PNG', () => void run('', async (session) => {
      const options = await pngOptions(api);
      if (!options || !active || signal.aborted) return '';
      notice = 'Exporting…';
      refresh();
      const saved = await host.png(path, session.current, options);
      return `Exported ${basename(saved)}`;
    }));
    const embed = action(toolbar, 'Copy embed link', () => void run('Copying…', async () => {
      await copyEmbed(document, path);
      return 'Embed link copied';
    }));
    const reload = action(toolbar, 'Reload drawing', () => void reloadDrawing());
    toolbar.append(status);
    save.title = 'Save drawing (Ctrl+S or Command+S)';

    function refresh() {
      if (!active || signal.aborted) return;
      const ready = current?.key !== undefined;
      const dirty = !!current && ready && current.key !== current.saved;
      const waiting = busy || !!current?.save;
      save.disabled = waiting || !dirty || !!current?.needsCopy;
      copy.disabled = waiting || !ready;
      png.disabled = waiting || !ready;
      embed.disabled = waiting || !ready;
      reload.disabled = waiting;
      reload.hidden = ready && !dirty && !notice;
      const detail = dirty ? 'Unsaved changes'
        : ready && !notice && !current?.needsCopy ? 'All changes saved' : '';
      const compatibility = current?.needsCopy ? 'This file contains elements or a format this editor cannot preserve. Use Save a copy.' : '';
      status.textContent = [notice, detail, compatibility].filter(Boolean).join(' · ');
    }

    function update(elements: Drawing['elements'], appState: AppState, files: Drawing['files']) {
      if (!active || signal.aborted || !current || appState.isLoading) return;
      const previous = current.key;
      const persistentState = serializeAsJSON([], appState, {}, 'local');
      current.current = { elements, appState, files };
      const live = elements.filter(({ isDeleted }) => !isDeleted);
      // Excalidraw increments the version and nonce when an element changes.
      // Selection, scroll, and zoom stay out of the file’s dirty state.
      current.key = JSON.stringify([persistentState, appState.theme, live
        .map((element) => [element.id, element.version, element.versionNonce,
          element.type === 'image' && element.fileId ? files[element.fileId]?.dataURL.length : undefined])]);
      if (previous === undefined) {
        current.saved = current.key;
        const ids = new Set(live.map(({ id }) => id));
        const original = current.drawing.elements.filter(({ isDeleted }) => !isDeleted);
        const version = current.drawing.original.version;
        current.needsCopy = (typeof version === 'number' && version > 2)
          || ids.size < original.length
          || original.some(({ id }) => !ids.has(id));
      }
      if (current.key !== previous) {
        if (!busy) notice = '';
        retain(current);
        refresh();
      }
    }

    async function run(label: string, operation: (session: Session) => Promise<string>) {
      if (!active || busy || !current || current.save) return;
      if (engine) update(engine.getSceneElements(), engine.getAppState(), engine.getFiles());
      if (current.key === undefined) return;
      busy = true;
      notice = label;
      refresh();
      try { notice = await operation(current); }
      catch (error) { notice = message(error); }
      finally { busy = false; refresh(); }
    }

    async function load(replacement?: Loaded) {
      if (!active || signal.aborted) return;
      if (!ownsEditor && mounted.has(path)) {
        notice = 'This drawing is open for editing in another pane.';
        refresh();
        return;
      }
      mounted.add(path);
      ownsEditor = true;
      busy = true;
      notice = 'Loading drawing…';
      refresh();
      try {
        const draft = replacement ? undefined : drafts.get(path);
        if (draft) current = draft;
        else {
          const loaded = replacement ?? await host.read(path, signal);
          current = { ...loaded, current: loaded.drawing };
        }
        if (!active || signal.aborted) return;
        const session = current;
        void session.save?.catch(() => {}).finally(() => refresh());
        const { elements, appState, files } = session.current;
        react = createRoot(canvas);
        react.render(createElement(Excalidraw, {
          initialData: { elements, appState: { ...appState, viewModeEnabled: false }, files, scrollToContent: true },
          excalidrawAPI: (value) => { engine = value; },
          onChange: update,
          langCode: 'en',
          aiEnabled: false,
          validateEmbeddable: () => false,
          UIOptions: { canvasActions: { export: false, saveAsImage: false, loadScene: false, saveToActiveFile: false } },
        }, createElement(MainMenu, null,
          createElement(MainMenu.DefaultItems.ChangeCanvasBackground),
          createElement(MainMenu.DefaultItems.ClearCanvas),
          createElement(MainMenu.DefaultItems.ToggleTheme),
          createElement(MainMenu.DefaultItems.Help),
        )));
        notice = '';
      } catch (error) {
        notice = message(error);
      } finally {
        busy = false;
        refresh();
      }
    }

    async function reloadDrawing() {
      if (busy || current?.save) return;
      busy = true;
      refresh();
      try {
        if (current && current.key !== current.saved && !await api.dialogs.open({
          title: 'Discard unsaved drawing changes?',
          mount(container, { close }) {
            action(container, 'Keep editing', () => close(false));
            action(container, 'Discard and reload', () => close(true));
          },
        })) return;
        if (!active || signal.aborted) return;
        const replacement = current ? await host.read(path, signal) : undefined;
        if (!active || signal.aborted) return;
        drafts.delete(path);
        react?.unmount();
        react = undefined;
        engine = undefined;
        current = undefined;
        await load(replacement);
      } catch (error) {
        notice = message(error);
      } finally {
        busy = false;
        refresh();
      }
    }

    panel.addEventListener('keydown', (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      event.stopPropagation();
      if (!save.disabled) save.click();
    }, { capture: true, signal });
    void load();
    return () => {
      active = false;
      react?.unmount();
      if (ownsEditor) mounted.delete(path);
      panel.remove();
    };
  };
}
