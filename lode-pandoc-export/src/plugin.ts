import { mount, unmount } from 'svelte';
import type { PandocApi, PandocFormat } from './host';
import PandocExport from './PandocExport.svelte';
import { PandocSession, errorMessage } from './session.svelte';

export function activate(api: PandocApi) {
  const { documentExport, commands, signal } = api;
  if (!documentExport) throw new Error('Update Lode and allow project read access to use Pandoc Export.');
  const registered = new Map<string, { format: PandocFormat; unregister: () => void }>();
  const session = new PandocSession(documentExport, syncFormats);
  const visible = ({ path, kind }: { path: string | null; kind: string | null }) => kind === 'note' && !!path ? true : null;

  function panel(root: HTMLElement, path?: string) {
    const component = mount(PandocExport, { target: root, props: { path, session } });
    return () => { void unmount(component); };
  }

  function syncFormats(formats: PandocFormat[]) {
    if (signal.aborted) return;
    for (const [writer, entry] of registered) {
      if (formats.some((format) => JSON.stringify(format) === JSON.stringify(entry.format))) continue;
      entry.unregister();
      registered.delete(writer);
    }
    for (const format of formats) {
      if (registered.has(format.writer)) continue;
      const unregister = commands.register(format.writer, {
        title: 'Export note as ' + format.label,
        keywords: format.extension + ' ' + format.writer + ' pandoc',
        available: visible,
        async run({ path }) {
          if (!path) return;
          try {
            const result = await session.export(path, format);
            if (result) documentExport.notify(format.label + ' exported' + (result.warning ? '\n' + result.warning : ''));
          } catch (failure) { documentExport.notify(errorMessage(failure)); }
        },
      });
      registered.set(format.writer, { format, unregister });
    }
  }

  commands.register('open', {
    title: 'Open Pandoc Export',
    keywords: 'export Word DOCX EPUB PowerPoint PPTX document formats',
    available: visible,
    async run({ path }) {
      if (path) await api.dialogs.open({ title: 'Pandoc Export', mount: (root) => panel(root, path) });
    },
  });
  commands.register('convert-ebook', {
    title: 'Convert ebook with Pandoc',
    keywords: 'import convert ebook EPUB FictionBook FB2 Markdown Word',
    available: () => true,
    async run() {
      await api.dialogs.open({ title: 'Convert ebook with Pandoc', mount: (root) => panel(root) });
    },
  });
  documentExport.registerPanel((root, { path }) => panel(root, path));
  void session.check();
}
