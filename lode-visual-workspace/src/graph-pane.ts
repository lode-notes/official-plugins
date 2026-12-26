import { mount, unmount } from 'svelte';
import { writable } from 'svelte/store';
import GraphExplorer from './GraphExplorer.svelte';
import type { PaneSnapshot, VisualWorkspaceApi } from './host';
import { loadSettings } from './settings';

type GraphTab = {
  view: { focus(): Promise<boolean> };
  center?: string;
  following: ReturnType<typeof writable<{ path?: string } | undefined>>;
  link?: { paneId: string; number: number };
  badges?: { graphPaneId: string; note?: string; remove(): void };
};

export function registerGraphPane(api: VisualWorkspaceApi) {
  const { workspace, menus, visualWorkspace: host } = api;
  if (!workspace?.registerTabBadge || !workspace.splitPane || !workspace.openFile || !menus) return;
  const { registerTabBadge, splitPane, openFile } = workspace;
  const t = host.t ?? ((text: string, values?: Record<string, string | number>) =>
    text.replace('{number}', String(values?.number ?? '')));
  const viewId = 'local-graph-pane';
  let nextLink = 1;
  const tabs = new Map<string, GraphTab>();

  function sync({ paneIds = [], panes }: PaneSnapshot) {
    for (const [path, tab] of tabs) {
      const graphIndex = panes.findIndex(({ tabs }) => tabs.some((entry) => entry.path === path));
      const editorIndex = tab.link ? paneIds.indexOf(tab.link.paneId) : -1;
      const graphPaneId = paneIds[graphIndex];
      if (!graphPaneId || editorIndex < 0 || editorIndex === graphIndex) tab.link = undefined;
      const active = panes[editorIndex]?.active;
      const note = active && host.isMarkdown(active) ? active : undefined;
      if (tab.link && note) tab.center = note;
      if (tab.link && tab.badges?.graphPaneId === graphPaneId && tab.badges.note === note) continue;
      tab.following.set(tab.link ? { path: tab.center } : undefined);
      tab.badges?.remove();
      tab.badges = undefined;
      if (!tab.link) continue;
      const badge = { text: `↔ ${tab.link.number}`, tooltip: t('Linked graph and editor'), tone: 'accent' as const };
      const graph = registerTabBadge(graphPaneId, path, badge);
      const editor = note ? registerTabBadge(tab.link.paneId, note, badge) : undefined;
      tab.badges = { graphPaneId, note, remove() { graph(); editor?.(); } };
    }
  }

  const link = (path: string, paneId: string) => {
    const snapshot = workspace.getPanes();
    const pane = snapshot.panes[snapshot.paneIds?.indexOf(paneId) ?? -1];
    const tab = tabs.get(path);
    if (!tab || tab.link?.paneId === paneId || pane?.tabs.some((entry) => entry.path === path)
      || !pane?.active || !host.isMarkdown(pane.active)) return;
    for (const other of tabs.values()) {
      if (other.link?.paneId === paneId) other.link = undefined;
    }
    tab.link = { paneId, number: nextLink++ };
    sync(snapshot);
  };

  workspace.onPaneChange(sync);
  workspace.registerViewType(viewId, {
    title: t('Local graph'),
    create(view) {
      const tab: GraphTab = { view, following: writable(undefined) };
      tabs.set(view.path, tab);
      return {
        mount(root) {
          const { filters, views } = loadSettings(api.project);
          const component = mount(GraphExplorer, { target: root, props: {
            host, project: api.project, initialCenter: tab.center, defaults: filters, savedViews: views,
            following: tab.following,
            onopen: async (path) => {
              const snapshot = workspace.getPanes();
              const index = tab.link ? snapshot.paneIds?.indexOf(tab.link.paneId) ?? -1 : -1;
              if (index >= 0 && host.isMarkdown(path)) await openFile(path, index, { preserveFocus: true });
              else await host.openFile(path);
            },
            ontag: host.openTag,
          } });
          return () => { void unmount(component); };
        },
        onClose() { tab.badges?.remove(); tabs.delete(view.path); },
      };
    },
  });

  menus.register('graph-pane-link', 'tab', ({ pane, path, viewPath }) => {
    const snapshot = workspace.getPanes();
    const paneId = snapshot.paneIds?.[pane];
    const graph = viewPath ? tabs.get(viewPath) : undefined;
    const linked = graph ?? (path && snapshot.panes[pane]?.active === path
      ? [...tabs.values()].find((tab) => tab.link?.paneId === paneId) : undefined);
    const unlink = linked?.link ? [{ label: t('Unlink graph and editor'), run() {
      linked.link = undefined;
      sync(workspace.getPanes());
    } }] : [];
    if (!viewPath || !graph) return unlink;
    return [...unlink, ...snapshot.panes.flatMap(({ active }, index) => {
      const target = snapshot.paneIds?.[index];
      if (!target || index === pane || target === graph.link?.paneId || !active || !host.isMarkdown(active)) return [];
      return [{ label: t('Link to pane {number}', { number: index + 1 }), run: () => link(viewPath, target) }];
    })];
  });

  api.commands.register('local-graph-beside', {
    title: t('Open local graph beside'),
    keywords: 'link graph editor pane follow note',
    available: ({ kind, path }) => kind === 'note' && path ? true : null,
    async run({ pane }) {
      const snapshot = workspace.getPanes();
      const origin = snapshot.paneIds?.[pane];
      if (!origin) return;
      const existing = [...tabs.values()].find((tab) => tab.link?.paneId === origin);
      if (existing) { await existing.view.focus(); return; }
      const other = snapshot.panes.findIndex((_, index) => index !== pane);
      const target = other >= 0 ? other : await splitPane(pane, 'horizontal');
      if (target === null) return;
      const view = await workspace.createView(viewId, { pane: target });
      if (!view) return;
      link(view.path, origin);
      const editor = workspace.getPanes().paneIds?.indexOf(origin) ?? -1;
      if (editor >= 0 && tabs.get(view.path)?.link) await workspace.focusPane?.(editor);
    },
  });
}
