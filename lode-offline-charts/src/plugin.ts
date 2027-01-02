import { t } from '../../shared/translate.js';
import { mount, unmount } from 'svelte';
import type { TrustedPluginContextV15 } from '@lode/plugin-sdk';
import ChartSetup from './ChartSetup.svelte';
import type { ChartFileReader } from './chart-file';
import { indexedTables } from './data';
import { renderChart } from './render';
import { chartFileFormat } from './source.ts';

export function activate(api: TrustedPluginContextV15) {
  const files = api.projectFiles;
  const attachmentPaths = files?.attachmentPaths;
  const notes = api.notes;
  const capture = api.editor.capture;
  if (!files || !attachmentPaths || !notes || !capture) {
    throw new Error(t('Update Lode to a version that supports the Offline Charts plugin.'));
  }
  const maxFileBytes = 2 * 1024 * 1024;
  const reader: ChartFileReader = {
    async readChartFile(path, previous) {
      if (!chartFileFormat(path)) throw new Error(t('Choose a CSV or TSV file inside this project.'));
      const file = await files.stat(path);
      const stamp = file.modified === undefined ? undefined : file.stamp;
      if (previous !== undefined && stamp === previous) return;
      if (file.size > maxFileBytes) throw new Error(t('This data file exceeds the 2 MiB chart limit.'));
      const bytes = await files.read(file, maxFileBytes, api.signal);
      return { stamp, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
    },
  };

  api.commands.register('offline-chart', {
    title: t('Create offline chart'),
    keywords: 'table csv tsv plot graph bar line scatter axis',
    available: ({ kind, view }) => kind === 'note' && view !== 'read' ? true : null,
    async run({ pane }) {
      const target = capture(pane);
      if (!target || target.ranges.length !== 1) throw new Error(t('Place a single cursor or selection in an editable note.'));
      const { anchor, head } = target.ranges[0];
      const selection = { from: Math.min(anchor, head), to: Math.max(anchor, head) };
      let paths: string[] = [];
      try { paths = attachmentPaths().filter((path) => chartFileFormat(path)).sort(); }
      catch { /* Table setup can proceed without attachment access. */ }
      const project = api.project.split(/[\\/]/).filter(Boolean).at(-1) ?? 'this project';
      const typeSetting = api.settings?.['default-chart-type'];
      const defaultType = typeSetting === 'Line' ? 'line' : typeSetting === 'Scatter' ? 'scatter' : 'bar';
      const preferFile = api.settings?.['prefer-file-source'] === true;
      await api.dialogs.open({
        title: t('Create offline chart'),
        mount(root, { close }) {
          const component = mount(ChartSetup, { target: root, props: {
            note: target.markdown, selection, project, reader, paths, defaultType, preferFile,
            oninsert(changes) {
              if (!target.apply(changes.map((change) => ({ ...change, to: change.from })))) return false;
              close();
              return true;
            },
            oncancel: () => close(),
          } });
          return () => { void unmount(component); };
        },
      });
    },
  });

  let lastTableIndex: { markdown: string; lookup: ReturnType<typeof indexedTables> } | undefined;
  for (const surface of ['reading', 'live-preview'] as const) {
    api.markdown.registerRenderHook(surface, (root, context) => {
      const scope = root.closest('[data-embed-path]');
      const editor = surface === 'live-preview' ? root.closest<HTMLElement>('.cm-editor') : null;
      const measure = () => { if (editor) api.codeMirror.view.EditorView.findFromDOM(editor)?.requestMeasure(); };
      let tableIndex: Promise<ReturnType<typeof indexedTables>> | undefined;
      const table = async (id: string) => {
        tableIndex ??= notes.read(context.path).then((markdown) => {
          if (lastTableIndex?.markdown !== markdown) lastTableIndex = { markdown, lookup: indexedTables(markdown) };
          return lastTableIndex.lookup;
        });
        return (await tableIndex)(id);
      };
      const remove: (() => void)[] = [];
      for (const code of root.querySelectorAll<HTMLElement>('pre > code[class~="language-lode-chart" i]')) {
        if (code.closest('[data-embed-path]') !== scope) continue;
        const pre = code.parentElement;
        if (!pre || pre.hidden) continue;
        const output = root.ownerDocument.createElement('div');
        pre.dataset.offlineChartFallback = '';
        pre.hidden = true;
        pre.after(output);
        remove.push(() => {
          output.remove();
          delete pre.dataset.offlineChartFallback;
          pre.hidden = false;
        });
        void renderChart(output, code.textContent ?? '', table, reader, context.signal, measure);
      }
      if (remove.length) return () => { remove.forEach((undo) => undo()); measure(); };
    });
  }
}
