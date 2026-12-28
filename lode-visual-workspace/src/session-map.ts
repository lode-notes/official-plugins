import { mount, unmount } from 'svelte';
import type { VisualWorkspaceApi } from './host';
import SessionMap from './SessionMap.svelte';

export type Visit = { id: number; path: string; parent?: number };

export function registerSessionMap({ visualWorkspace: host, workspace, commands }: VisualWorkspaceApi) {
  if (!workspace || !host.onNoteLink) return;
  const t = host.t ?? ((text: string) => text);
  const visits = new Map<number, Visit>();
  const recent = new Map<string, Visit>();
  let next = 0;
  let current: Visit | undefined;
  let activePath: string | null = null;
  let restoring = false;

  function add(path: string, parent?: number) {
    const visit = { id: ++next, path, parent };
    visits.set(visit.id, visit);
    if (visits.size > 150) {
      const oldest = visits.values().next().value!;
      visits.delete(oldest.id);
      if (recent.get(oldest.path) === oldest) recent.delete(oldest.path);
    }
    return visit;
  }

  function branch(visit: Visit) {
    const steps = [visit];
    while (visit.parent !== undefined) {
      const parent = visits.get(visit.parent);
      if (!parent) break;
      steps.push(parent);
      visit = parent;
    }
    return steps.reverse();
  }

  function select(visit: Visit) {
    current = visit;
    recent.set(visit.path, visit);
  }

  workspace.onPaneChange(({ panes, focusedPane }) => {
    const path = panes[focusedPane]?.active ?? null;
    if (path === activePath) return;
    activePath = path;
    if (restoring || !path || !host.isMarkdown(path)) return;
    const ancestor = current && branch(current).findLast((visit) => visit.path === path);
    select(ancestor ?? recent.get(path) ?? add(path));
  });
  host.onNoteLink((from, to) => {
    if (restoring) return;
    const source = recent.get(from) ?? add(from);
    recent.set(from, source);
    const known = [...visits.values()].find(({ path, parent }) => path === to && parent === source.id);
    select(known ?? add(to, source.id));
  });

  async function open() {
    if (restoring) return;
    const snapshot = [...visits.values()];
    const linked = new Set(snapshot.filter(({ parent }) => parent !== undefined && visits.has(parent)).map(({ path }) => path));
    const parents = new Set(snapshot.map(({ parent }) => parent));
    const visible = snapshot.filter(({ parent, path, id }) =>
      id === current?.id || parent !== undefined || parents.has(id) || !linked.has(path));
    await host.openDialog({ title: t('Session map'), mount(root, { close }) {
      const controller = new AbortController();
      const component = mount(SessionMap, { target: root, props: {
        host, visits: visible, current: current?.id,
        async restore(steps) {
          restoring = true;
          let complete = true;
          try {
            for (const step of steps) {
              if (controller.signal.aborted) return false;
              if (await host.openFile(step.path)) select(step);
              else complete = false;
            }
            if (controller.signal.aborted) return false;
            if (complete) close();
            return complete;
          } finally { restoring = false; }
        },
      } });
      return () => { controller.abort(); void unmount(component); };
    } });
  }

  commands.register('session-map', {
    title: t('Open session map'),
    keywords: 'history visited notes followed links restore branch navigation',
    run: open,
  });
  return open;
}
