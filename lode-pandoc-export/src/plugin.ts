import { t } from '../../shared/translate.js';
import { mount, unmount } from 'svelte';
import type { PandocApi, PandocFormat, PandocSettings } from './host';
import PandocExport from './PandocExport.svelte';
import { PandocSession, errorMessage } from './session.svelte';

const writersByLabel = new Map([
  ['Word', 'docx'], ['OpenDocument', 'odt'], ['EPUB 3', 'epub3'],
  ['PowerPoint', 'pptx'], ['Pandoc HTML', 'html5'], ['GitHub Markdown', 'gfm'],
]);
function preferredWriter(settings?: PandocSettings) {
  const label = settings?.['default-format'];
  return (typeof label === 'string' ? writersByLabel.get(label) : undefined) ?? 'docx';
}

export function activate(api: PandocApi) {
  const { documentExport, commands, signal } = api;
  if (!documentExport) throw new Error(t('Update Lode and allow project read access to use Pandoc Export.'));
  const registered = new Map<string, { format: PandocFormat; unregister: () => void }>();
  const session = new PandocSession(documentExport, syncFormats);
  session.setPreferredWriter(preferredWriter(api.settings));
  api.onSettingsChange?.((settings) => session.setPreferredWriter(preferredWriter(settings)));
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
            const options = api.settings?.['reuse-format-options'] === true ? session.savedOptions(format.writer) : undefined;
            const result = await session.export(path, format, options);
            if (result) documentExport.notify(format.label + ' exported' + (result.warning ? '\n' + result.warning : ''));
          } catch (failure) { documentExport.notify(errorMessage(failure)); }
        },
      });
      registered.set(format.writer, { format, unregister });
    }
  }

  commands.register('open', {
    title: t('Open Pandoc Export'),
    keywords: 'export Word DOCX EPUB PowerPoint PPTX document formats',
    available: visible,
    async run({ path }) {
      if (path) await api.dialogs.open({ title: t('Pandoc Export'), mount: (root) => panel(root, path) });
    },
  });
  commands.register('convert-ebook', {
    title: t('Convert ebook with Pandoc'),
    keywords: 'import convert ebook EPUB FictionBook FB2 Markdown Word',
    available: () => true,
    async run() {
      await api.dialogs.open({ title: t('Convert ebook with Pandoc'), mount: (root) => panel(root) });
    },
  });
  documentExport.registerPanel((root, { path }) => panel(root, path));
  void session.check();
}
