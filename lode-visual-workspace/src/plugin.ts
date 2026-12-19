import { mount, unmount } from 'svelte';
import type { VisualWorkspaceApi } from './host';
import GraphExplorer from './GraphExplorer.svelte';
import PropertyBoard from './PropertyBoard.svelte';
import CanvasPreview from './CanvasPreview.svelte';
import Settings from './Settings.svelte';
import { loadSettings } from './settings';

export function activate(api: VisualWorkspaceApi) {
  const host = api.visualWorkspace;
  if (!host) throw new Error('Update Lode and allow project read access to use Visual Workspace.');

  async function openGraph(center?: string) {
    const { filters, views } = loadSettings(api.project);
    await host.openDialog({
      title: 'Note graph',
      mount(root, { close }) {
        const component = mount(GraphExplorer, { target: root, props: {
          host, project: api.project, initialCenter: center, defaults: filters, savedViews: views,
          onopen: async (path) => {
            if (await host.openFile(path)) close();
          },
          ontag: (tag) => { close(); host.openTag(tag); },
        } });
        return () => { void unmount(component); };
      },
    });
  }

  api.commands.register('vault-graph', {
    title: 'Open project graph',
    keywords: 'project-wide backlinks connections network map tags attachments orphans',
    run: () => openGraph(),
  });
  api.commands.register('local-graph-map', {
    title: 'Open local graph map',
    keywords: 'incoming outgoing linked notes spatial canvas',
    available: ({ kind, path }) => kind === 'note' && path ? true : null,
    run: ({ path }) => openGraph(path ?? undefined),
  });
  api.commands.register('property-board', {
    title: 'Open note property board',
    keywords: 'kanban yaml status frontmatter columns',
    async run() {
      await host.openDialog({
        title: 'Note property board',
        mount(root, { close }) {
          const component = mount(PropertyBoard, { target: root, props: {
            host, grouping: loadSettings(api.project).grouping,
            onopen: async (path) => { if (await host.openFile(path)) close(); },
          } });
          return () => { void unmount(component); };
        },
      });
    },
  });
  api.settingsPages.register('preferences', {
    title: 'Visual Workspace preferences',
    mount(root) {
      const component = mount(Settings, { target: root, props: { project: api.project } });
      return () => { void unmount(component); };
    },
  });
  host.registerCanvas((root, context) => {
    root.classList.add('visual-canvas-host');
    const component = mount(CanvasPreview, { target: root, props: { host, context } });
    return () => { void unmount(component); root.classList.remove('visual-canvas-host'); };
  });
}
