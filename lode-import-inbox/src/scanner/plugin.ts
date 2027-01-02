import { t } from '../translate.js';
import { mount, unmount } from 'svelte';
import type { ProjectHost } from '../../../shared/project-host';
import Scanner from './Scanner.svelte';
import { contactFile, fileLink } from './contact';
import { filters, renderScan } from './image';

type NoteContext = { path: string | null; pane: number; kind: string | null; view: string };
type Capture = {
  path: string;
  markdown: string;
  apply(changes: readonly { from: number; to: number; insert: string }[]): boolean;
};
type Settings = Readonly<Record<string, string | boolean | undefined>>;
export type ScannerHost = Pick<ProjectHost, 'platform' | 'projectFiles' | 'conversion'> & {
  readonly settings?: Settings;
  onSettingsChange?(listener: (values: Settings) => void): () => void;
  readonly editor?: { capture?(pane: number): Capture | null };
  readonly commands: { register(id: string, command: {
    title: string; keywords: string; available(context: NoteContext): boolean | string | null;
    run(context: NoteContext): Promise<void>;
  }): unknown };
  readonly menus?: { register(id: string, surface: 'editor', items: (context: NoteContext) =>
    readonly { label: string; run(context: NoteContext): Promise<void> }[]): unknown };
  readonly dialogs: { open(modal: { title: string; mount(root: HTMLElement, context: {
    signal: AbortSignal; close(): void;
  }): () => void }): Promise<unknown> };
};

export function activateScanner(api: ScannerHost) {
  const { projectFiles, conversion } = api;
  if (!projectFiles || !conversion || !api.editor?.capture) return;
  const title = t('Scan into current note');
  const needsEditor = t('Open a Markdown note in editing mode to scan into it.');
  const available = ({ kind, view }: NoteContext) => kind === 'note' && view !== 'read';
  let settings = api.settings;
  api.onSettingsChange?.((values) => { settings = values; });

  const run = async ({ path, pane }: NoteContext) => {
    if (!path) return;
    const noteEditor = () => {
      const editor = api.editor?.capture?.(pane);
      if (!editor || editor.path !== path) throw new Error(needsEditor);
      return editor;
    };
    noteEditor();
    const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')));
    const filter = filters.find((option) => option === settings?.['scan-cleanup']) ?? 'Color';
    const limit = [1600, 2400, 3200].find((size) => String(size) === settings?.['scan-resolution']) ?? 2400;
    const language = Object.entries(conversion.ocrLanguages).find(([, label]) => label === settings?.['card-ocr-language'])?.[0] ?? 'eng';

    await api.dialogs.open({ title, mount(root, { signal, close }) {
      let scanPath: string | undefined;
      let contactPath: string | undefined;
      const component = mount(Scanner, { target: root, props: {
        mobile: api.platform === 'mobile', filter, limit, language, conversion, signal, close,
        hasSavedFile: () => !!scanPath,
        async save(pages, contact) {
          signal.throwIfAborted();
          noteEditor();
          if (!scanPath) {
            const file = contact
              ? new File([(await renderScan(pages[0], limit)).image], 'Business card.jpg', { type: 'image/jpeg' })
              : await (await import('./pdf')).scanPdf(pages, limit, signal);
            signal.throwIfAborted();
            noteEditor();
            scanPath = await projectFiles.importFile(folder, file);
          }
          try {
            signal.throwIfAborted();
            if (contact && !contactPath) {
              contactPath = await projectFiles.importFile(folder, contactFile(contact, scanPath));
            }
            signal.throwIfAborted();
            const editor = noteEditor();
            const end = editor.markdown.length;
            const separator = end === 0 || editor.markdown.endsWith('\n\n') ? '' : editor.markdown.endsWith('\n') ? '\n' : '\n\n';
            const link = contactPath ? fileLink(contactPath, 'Contact note') : fileLink(scanPath, 'Scanned document');
            if (!editor.apply([{ from: end, to: end, insert: separator + link + '\n' }])) throw new Error(needsEditor);
          } catch (cause) {
            const reason = cause instanceof Error ? cause.message : String(cause);
            throw new Error(t('Saved {path} in the project. The note link could not be added. {reason}', { path: contactPath ?? scanPath, reason }));
          }
        },
      } });
      return () => { void unmount(component); };
    } });
  };

  api.commands.register('scan-note', {
    title, keywords: 'camera document scanner receipt whiteboard PDF photos business card OCR contact',
    available: (context) => available(context) || needsEditor,
    run,
  });
  api.menus?.register('scan-note', 'editor', (context) => available(context) ? [{ label: title, run }] : []);
}
