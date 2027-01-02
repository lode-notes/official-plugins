import { mount, unmount } from 'svelte';
import type { GraphBookmark, VisualWorkspaceApi } from './host';
import GraphExplorer from './GraphExplorer.svelte';
import PropertyBoard from './PropertyBoard.svelte';
import CanvasTab from './CanvasTab.svelte';
import CanvasCreate from './CanvasCreate.svelte';
import { writable } from 'svelte/store';
import type { CanvasDraft, CanvasScene } from './canvas-document';
import Settings from './Settings.svelte';
import { loadSettings } from './settings';
import { registerGraphPane } from './graph-pane';
import { registerSessionMap } from './session-map';
import { registerBasesMap } from './bases-map/map.js';

export function activate(api: VisualWorkspaceApi) {
  const host = api.visualWorkspace;
  const t = host?.t ?? ((message: string) => message);
  if (!host) throw new Error(t('Update Lode and allow project read access to use Visual Workspace.'));
  registerGraphPane(api);
  registerBasesMap(api);
  const openSessionMap = registerSessionMap(api);
  const files = api.projectFiles;
  const drafts = new Map<string, CanvasDraft>();
  const editors = new Set<string>();
  const clipboard = writable<CanvasScene | undefined>(undefined);

  if (files?.replace) api.commands.register('new-canvas', {
    title: t('New Canvas'),
    keywords: 'create .canvas board cards JSON Canvas',
    async run({ path }) {
      await host.openDialog({ title: t('New Canvas'), mount(root, { close }) {
        const component = mount(CanvasCreate, { target: root, props: {
          host, files, folder: path ? host.parentPath(path) : '', close,
        } });
        return () => { void unmount(component); };
      } });
    },
  });

  async function openGraph({ path, view }: GraphBookmark = {}) {
    const { filters, views } = loadSettings(api.project);
    const savedView = views.find(({ name }) => name === view);
    if (view && !savedView) throw new Error(host.t?.('The bookmarked graph view no longer exists.') ?? 'The bookmarked graph view no longer exists.');
    await host.openDialog({
      title: t('Note graph'),
      mount(root, { close }) {
        const component = mount(GraphExplorer, { target: root, props: {
          host, project: api.project, initialCenter: path, defaults: savedView ?? filters, savedViews: views, initialView: savedView,
          onopen: async (path) => {
            if (await host.openFile(path)) close();
          },
          ontag: (tag) => { close(); host.openTag(tag); },
          onsessionmap: openSessionMap && (() => { close(); void openSessionMap(); }),
        } });
        return () => { void unmount(component); };
      },
    });
  }

  host.registerGraphBookmarkViewer?.(openGraph);
  api.commands.register('vault-graph', {
    title: t('Open project graph'),
    keywords: 'project-wide backlinks connections network map tags attachments orphans unresolved',
    run: () => openGraph(),
  });
  api.commands.register('local-graph-map', {
    title: t('Open local graph map'),
    keywords: 'incoming outgoing linked notes spatial canvas',
    available: ({ kind, path }) => kind === 'note' && path ? true : null,
    run: ({ path }) => openGraph({ path: path ?? undefined }),
  });
  api.commands.register('property-board', {
    title: t('Open note property board'),
    keywords: 'kanban yaml status frontmatter columns',
    async run() {
      await host.openDialog({
        title: t('Note property board'),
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
    title: t('Visual Workspace preferences'),
    mount(root) {
      const component = mount(Settings, { target: root, props: { project: api.project, host } });
      return () => { void unmount(component); };
    },
  });
  host.registerCanvas((root, context) => {
    root.classList.add('visual-canvas-host');
    const component = mount(CanvasTab, { target: root, props: {
      host, context, files, drafts, editors, clipboard, editOnOpen: loadSettings(api.project).editCanvasOnOpen,
    } });
    return () => { void unmount(component); root.classList.remove('visual-canvas-host'); };
  });
}
