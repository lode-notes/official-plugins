import { activate as registerMeetings } from './meetings/webview.js';
import { activate as registerRunbooks } from './runbooks/webview.js';
import { mount, unmount } from 'svelte';
import { registerHome, type HomeHost } from './home-state.svelte';
import ContactTimeline from './ContactTimeline.svelte';
import Records from './Records.svelte';
import Objects from './Objects.svelte';
import Inspector from './Inspector.svelte';
import type { Capture } from './inspect';
import SchemaReport from './SchemaReport.svelte';
import { t } from './translate';
import MarkdownBoard from './MarkdownBoard.svelte';
import TaskPlanner from './TaskPlanner.svelte';
import TaskQuery from './TaskQuery.svelte';
import TaskPage from './TaskPage.svelte';
import TaskSettings from './TaskSettings.svelte';
import { registerInlineBoards } from './inline-board-view.js';
import { noteTitle, type JournalKind } from './markdown';
import { loadSettings, type InboxDateFilter } from './settings';
import { PlanningState, type NoteAccess } from './state.svelte';
import { planTaskEdit } from './tasks';

type Cleanup = () => void;
export interface Host extends HomeHost {
  platform: 'desktop' | 'mobile';
  registerProtocolHandler?(action: string, handler: (url: URL) => Promise<void>): Cleanup;
  project: string;
  notes?: NoteAccess;
  editor?: { capture?(pane: number): Capture | null };
  journal?: { currentDate(): Date | undefined; open(kind: JournalKind, date: Date): Promise<void> };
  dialogs: { open(options: {
    title: string;
    mount(root: HTMLElement, context: { close(): void }): Cleanup;
  }): Promise<unknown> };
  commands: { register(id: string, command: {
    title: string; keywords?: string;
    available?(context: { path: string | null; kind: string | null }): boolean | null;
    run(context: { path: string | null; kind: string | null; pane: number }): void | Promise<void>;
  }): Cleanup };
  settingsPages: { register(id: string, page: { title: string; mount(root: HTMLElement): Cleanup }): Cleanup };
  bases?: { registerView(id: string, view: { title: string; mount(root: HTMLElement, context: {
    subscribe(listener: (snapshot: {
      total: number; indexing: boolean; readRows(offset: number, limit: number): readonly { path: string }[];
    } | null) => void): Cleanup;
    open(path: string): void;
  }): Cleanup }): Cleanup };
  markdown: {
    registerTaskEdit?(edit: typeof planTaskEdit): Cleanup;
    registerRenderHook(surface: 'reading' | 'live-preview',
      render: (root: HTMLElement, context: { path: string }) => void | Cleanup): Cleanup;
  };
}

export function activate(api: Host) {
  if (!api.notes || !api.markdown.registerTaskEdit) throw new Error(t('Update Lode to use Tasks and Planning.'));
  const planning = new PlanningState(api.notes);
  const notes = api.notes;
  api.markdown.registerTaskEdit((source, offset, status, cycle) =>
    planTaskEdit(source, offset, status, cycle, cycle ? loadSettings(api.project).states : [], t('Done')));
  registerInlineBoards(api);
  registerRunbooks(api);
  if (api.platform === 'desktop') registerMeetings(api);
  registerHome(api, planning);

  const page = 'task-page';
  const key = `lode:task-pages:1:${api.project}`;
  const links = Boolean(api.registerProtocolHandler);
  api.workspace.registerViewType(page, { title: t('Task page'), create: view => ({
    mount(root) {
      let stop;
      try { stop = planning.connect(); }
      catch { root.textContent = t('Allow note access to load project data.'); return () => {}; }
      const component = mount(TaskPage, { target: root, props: { key, planning, view, links } });
      return () => { void unmount(component); stop(); };
    },
  }) });
  api.commands.register(page, { title: t('Open task page'), keywords: 'query bookmark overdue link',
    async run() { await api.workspace.createView(page); } });
  api.registerProtocolHandler?.('tasks', async url => {
    const query = url.searchParams.get('q')?.trim();
    if (query) await api.workspace.createView(page, { state: query });
  });
  api.settingsPages.register(page, { title: t('Task page'), mount(root) {
    const component = mount(TaskPage, { target: root, props: { key, planning, links } });
    return () => { void unmount(component); };
  } });

  for (const [id,title] of [['browse-index', t('Browse index')], ['inspect-cursor', t('Inspect at cursor')]]) {
    api.commands.register(id, { title, keywords: 'index fields tags ranges paragraph task',
      available: ctx => id === 'browse-index' || ctx.kind === 'note' ? true : null,
      async run({ pane }) {
        let capture: Capture | null | undefined;
        if (id === 'inspect-cursor') {
          try { capture = api.editor?.capture?.(pane) ?? null; }
          catch { capture = null; }
        }
        await api.dialogs.open({ title: t('Index inspector'), mount(root, { close }) {
          let stop: Cleanup;
          try { stop = planning.connect(); }
          catch {
            root.textContent = t('Allow note access to load project data.');
            return () => { root.textContent = ''; };
          }
          const component = mount(Inspector, { target: root, props: { planning, project: api.project, capture, close } });
          return () => { void unmount(component); stop(); };
        } });
      },
    });
  }

  function explorer(root: HTMLElement, settings = false, source?: string, report = false) {
    let stop: Cleanup | undefined;
    try { if (!settings) stop = planning.connect(); }
    catch {
      root.textContent = t('Allow note access to load project data.');
      return () => { root.textContent = ''; };
    }
    const props = { planning, project: api.project, settings };
    const component = report ? mount(SchemaReport, { target: root, props })
      : mount(Objects, { target: root, props: { ...props, source } });
    return () => { void unmount(component); stop?.(); };
  }
  for (const [id, title, command, keywords] of [
    ['objects', t('Object explorer'), t('Open object explorer'), 'graph relationships query tags records'],
    ['schema-report', t('Schema validation'), t('Validate tag schemas'), 'audit properties records links'],
  ]) {
    const render = (root: HTMLElement, settings: boolean) => explorer(root, settings, undefined, id === 'schema-report');
    api.settingsPages.register(id, { title, mount: root => render(root, true) });
    api.workspace.registerViewType(id, { title, create: () => ({ mount: root => render(root, false) }) });
    api.commands.register(id, { title: command, keywords, async run() {
      const view = api.workspace.getViews(id)[0];
      if (view) await view.focus();
      else await api.workspace.createView(id);
    } });
  }

  api.settingsPages.register('records', { title: t('Records'), mount(root) {
    const component = mount(Records, { target: root, props: { planning, project: api.project, settings: true } });
    return () => { void unmount(component); };
  } });
  api.commands.register('edit-records', {
    title: t('Edit note records'), keywords: 'yaml decision form',
    available: ctx => ctx.kind === 'note' ? true : null,
    async run({ path, kind }) {
      if (!path || kind !== 'note') return;
      await api.dialogs.open({ title: t('Records'), mount(root) {
        const component = mount(Records, { target: root, props: { planning, project: api.project, path } });
        return () => { void unmount(component); };
      } });
    },
  });
  for (const [id, title] of [['contact-timeline', t('Contact and project timeline')], ['records', t('Records')]]) {
    api.bases?.registerView(id, { title, mount(root, context) {
      let stop: Cleanup;
      try { stop = planning.connect(); }
      catch {
        root.textContent = id === 'records' ? t('Allow note access to load project data.') :
          t('Allow Tasks and Planning to read project notes to show this timeline.');
        return () => { root.textContent = ''; };
      }
      const component = id === 'records'
        ? mount(Records, { target: root, props: { planning, project: api.project, open: context.open } })
        : mount(ContactTimeline, { target: root, props: { planning, open: context.open } });
      const unsubscribe = context.subscribe((snapshot) => {
        const paths = new Set<string>();
        if (snapshot) {
          for (let offset = 0; offset < snapshot.total; offset += 500) {
            for (const row of snapshot.readRows(offset, 500)) paths.add(row.path);
          }
        }
        component.update(snapshot ? [...paths] : null, !snapshot || snapshot.indexing);
      });
      return () => { unsubscribe(); void unmount(component); stop(); };
    } });
  }

  api.commands.register('open-markdown-board', {
    title: t('Open Markdown board'), keywords: 'kanban cards lanes',
    available: (context) => context.kind === 'note' && context.path !== null ? true : null,
    async run({ path, kind }) {
      if (kind !== 'note' || !path) return;
      await api.dialogs.open({ title: t('{note} — Markdown board', { note: noteTitle(path) }), mount(root) {
        const component = mount(MarkdownBoard, { target: root, props: { notes, path } });
        return () => { void unmount(component); };
      } });
    },
  });

  function register(id: string, title: string, keywords: string, opening: InboxDateFilter | 'calendar' | 'create' | 'inbox') {
    api.commands.register(id, { title, keywords, run: async (context) => {
      const journal = api.journal;
      await api.dialogs.open({ title: t('Tasks and Planning'), mount(root, { close }) {
        let stop: Cleanup;
        try { stop = planning.connect(); }
        catch {
          root.textContent = t('Allow note access to load project data.');
          return () => { root.textContent = ''; };
        }
        const component = mount(TaskPlanner, { target: root, props: {
          planning, project: api.project, initialNote: context.kind === 'note' ? context.path ?? undefined : undefined,
          initialCalendarDate: opening === 'calendar' ? journal?.currentDate() ?? new Date() : undefined,
          initialFilter: opening === 'today' || opening === 'upcoming' || opening === 'overdue' ? opening : undefined,
          createTask: opening === 'create',
          onopen: async (task) => { close(); await planning.openTask(task); },
          onjournal: journal && (async (kind, date) => { close(); await journal.open(kind, date); }),
        } });
        return () => { void unmount(component); stop(); };
      } });
    } });
  }

  register('tasks-planning', t('Open task planner'), 'inbox due dates recurrence priority calendar agenda kanban board', 'inbox');
  register('task-calendar', t('Open task calendar'), 'month journal daily weekly', 'calendar');
  register('create-task', t('Create task'), 'add task checkbox inbox', 'create');
  for (const [filter, title] of [
    ['today', t('Open Today tasks')], ['upcoming', t('Open Upcoming tasks')], ['overdue', t('Open Overdue tasks')],
  ] as const) {
    register('tasks-' + filter, title, 'due scheduled start date', filter);
  }

  api.settingsPages.register('preferences', { title: t('Planner settings'), mount(root) {
    const component = mount(TaskSettings, { target: root, props: { project: api.project } });
    return () => { void unmount(component); };
  } });

  const rendered = new WeakSet<HTMLElement>();
  for (const surface of ['reading', 'live-preview'] as const) {
    api.markdown.registerRenderHook(surface, (root, { path }) => {
      const scope = root.closest('[data-embed-path]');
      const cleanups: Cleanup[] = [];
      for (const code of root.querySelectorAll<HTMLElement>('pre > code.language-tasks, pre > code.language-objects')) {
        const fallback = code.parentElement!;
        if (rendered.has(fallback) || code.closest('[data-embed-path]') !== scope) continue;
        const target = document.createElement('div');
        fallback.after(target);
        const source = code.textContent ?? '';
        let dispose: Cleanup;
        if (code.classList.contains('language-objects')) dispose = explorer(target, false, source);
        else {
          let stop: Cleanup;
          try { stop = planning.connect(); }
          catch { target.remove(); continue; }
          const component = mount(TaskQuery, { target, props: { planning, origin: path, source } });
          dispose = () => { void unmount(component); stop(); };
        }
        const hidden = fallback.hidden;
        rendered.add(fallback);
        fallback.hidden = true;
        cleanups.push(() => {
          dispose();
          target.remove();
          fallback.hidden = hidden;
          rendered.delete(fallback);
        });
      }
      if (cleanups.length) return () => cleanups.forEach((cleanup) => cleanup());
    });
  }
}
