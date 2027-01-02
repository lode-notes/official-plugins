import { mount, unmount, untrack } from 'svelte';
import type { Host } from './plugin';
import Home from './Home.svelte';
import type { PlanningState } from './state.svelte';
import { t } from './translate';

type Stop = () => void;
type Target = { kind: string | null; path: string | null };
export interface HomeHost {
  workspace: {
    registerViewType(id: string, view: { title: string; create(view: {
      getState(): { data: unknown }; setState(data: string): void; setTitle(title: string): void;
    }): { mount(root: HTMLElement): Stop } }): Stop;
    getViews(id: string): readonly { focus(): Promise<boolean> }[];
    createView(id: string, options?: { state: string }): Promise<unknown>;
  };
  menus: { register(id: string, surface: string, items: (target: Target) => { label: string; run(): void }[]): Stop };
  fileTree?: { registerBadge(path: string, badge: { text: string; tooltip: string; tone: 'accent' }): Stop };
  onDispose(stop: Stop): Stop;
  signal: AbortSignal;
}

export const labels = {
  pins: t('Pinned notes'), recent: t('Recent changes'), tasks: t('Tasks'),
  calendar: t('Calendar'), searches: t('Saved searches'), scratch: t('Scratch pad'), folder: t('Folder notes'),
};
export const defaults = () => ({
  columns: 3, limit: 10, startup: false, badges: true, track: true, title: '',
  widgets: (Object.keys(labels) as (keyof typeof labels)[]).map(id => ({
    id, visible: true, width: 1, height: id === 'calendar' ? 2 : 1,
  })),
});
export class HomeState {
  options = $state(defaults());
  pins = $state<string[]>([]);
  searches = $state<string[]>([]);
  recent = $state<string[]>([]);
  scratch = $state('');
  folder = $state('');
  visited = $state(false);
  browse = $state(0);
  error = $state(false);
  denied = $state(false);
  toggle(path: string) {
    this.pins = this.pins.includes(path) ? this.pins.filter(p => p !== path) : [path, ...this.pins];
  }
}

export function registerHome(api: Host, planning: PlanningState) {
  const home = new HomeState();
  const key = `lode:home:1:${api.project}`;
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (data) {
      for (const field of ['pins', 'recent', 'searches'] as const)
        if (Array.isArray(data[field])) home[field] = data[field].filter((p: unknown) => typeof p === 'string');
      if (typeof data.scratch === 'string') home.scratch = data.scratch;
      if (typeof data.folder === 'string') home.folder = data.folder;
      home.visited = data.visited === true;
      if (Array.isArray(data.options?.widgets) && Object.keys(labels).every(id =>
        data.options.widgets.some((w: { id: string }) => w?.id === id))) home.options = data.options;
    }
  } catch { home.error = true; }

  const show = async () => {
    const view = api.workspace.getViews('home')[0];
    if (view) await view.focus();
    else await api.workspace.createView('home');
  };
  function render(root: HTMLElement, settings = false) {
    let stop: Stop | undefined;
    if (!settings) {
      home.visited = true;
      try { stop = planning.connect(); home.denied = false; }
      catch { home.denied = true; }
    }
    const component = mount(Home, { target: root, props: { home, planning, settings, project: api.project, journal: api.journal } });
    return () => { void unmount(component); stop?.(); };
  }
  api.workspace.registerViewType('home', { title: t('Home'), create: () => ({ mount: root => render(root) }) });
  api.commands.register('home', { title: t('Open Home dashboard'), keywords: 'pins scratch calendar', run: show });
  api.commands.register('home-pin', {
    title: t('Toggle Home pin'), available: ctx => ctx.kind === 'note' ? true : null,
    run: ({ path, kind }) => { if (kind === 'note' && path) home.toggle(path); },
  });
  api.menus.register('home-pin', 'file-tree', ({ kind, path }) => {
    if (kind === 'note' && path) return [{ label: home.pins.includes(path) ? t('Unpin from Home') : t('Pin to Home'), run: () => home.toggle(path) }];
    if (kind === 'folder' && path !== null) return [{ label: t('Browse folder in Home'), run() {
      home.folder = path;
      home.browse++;
      home.options.widgets.find(w => w.id === 'folder')!.visible = true;
      void show();
    } }];
    return [];
  });
  api.settingsPages.register('home', { title: t('Home dashboard'), mount: root => render(root, true) });
  api.onDispose($effect.root(() => {
    $effect(() => {
      const { options, pins, searches, scratch, recent, folder, visited } = home;
      const value = JSON.stringify({ options, pins, searches, scratch, recent, folder, visited });
      try { localStorage.setItem(key, value); home.error = false; }
      catch { home.error = true; }
    });
    $effect(() => {
      if (!api.fileTree || !home.options.badges) return;
      const stops = home.pins.map(path => api.fileTree!.registerBadge(path, { text: '★', tooltip: t('Pinned notes'), tone: 'accent' }));
      return () => stops.forEach(stop => stop());
    });
    $effect(() => {
      if (!home.visited || !home.options.track || home.denied) return;
      try { return untrack(() => planning.connect()); }
      catch { home.denied = true; }
    });
    let previous: Map<string, string> | undefined;
    $effect(() => {
      const { documents, indexing } = planning.snapshot;
      if (!home.visited || indexing) {
        if (!documents.length) previous = undefined;
        return;
      }
      const current = new Map(documents.map(d => [d.path, d.source]));
      if (previous) {
        const changed = documents.filter(d => previous!.get(d.path) !== d.source).map(d => d.path);
        if (changed.length) home.recent = [...new Set([...changed, ...untrack(() => [...home.recent])])].slice(0, 100);
      }
      previous = current;
    });
  }));
  if (home.options.startup) queueMicrotask(() => { if (!api.signal.aborted) void show(); });
}
