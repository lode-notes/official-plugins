import { mount, unmount } from 'svelte';
import ContactTimeline from './ContactTimeline.svelte';
import MarkdownBoard from './MarkdownBoard.svelte';
import TaskPlanner from './TaskPlanner.svelte';
import TaskQuery from './TaskQuery.svelte';
import TaskSettings from './TaskSettings.svelte';
import { registerInlineBoards } from './inline-board-view.js';
import { noteTitle, type JournalKind } from './markdown';
import type { InboxDateFilter } from './settings';
import { PlanningState, type NoteAccess } from './state.svelte';
import { planTaskEdit } from './tasks';

type Cleanup = () => void;
interface Host {
  project: string;
  notes?: NoteAccess;
  journal?: { currentDate(): Date | undefined; open(kind: JournalKind, date: Date): Promise<void> };
  dialogs: { open(options: {
    title: string;
    mount(root: HTMLElement, context: { close(): void }): Cleanup;
  }): Promise<unknown> };
  commands: { register(id: string, command: {
    title: string; keywords?: string;
    available?(context: { path: string | null; kind: string | null }): boolean | null;
    run(context: { path: string | null; kind: string | null }): void | Promise<void>;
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
  if (!api.notes || !api.markdown.registerTaskEdit) throw new Error('Update Lode to use Tasks and Planning.');
  const planning = new PlanningState(api.notes);
  const notes = api.notes;
  api.markdown.registerTaskEdit(planTaskEdit);
  registerInlineBoards(api);

  api.bases?.registerView('contact-timeline', { title: 'Contact and project timeline', mount(root, context) {
    let stop: Cleanup;
    try { stop = planning.connect(); }
    catch {
      root.textContent = 'Allow Tasks and Planning to read project notes to show this timeline.';
      return () => { root.textContent = ''; };
    }
    const component = mount(ContactTimeline, { target: root, props: { planning, open: context.open } });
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

  api.commands.register('open-markdown-board', {
    title: 'Open Markdown board', keywords: 'kanban cards lanes',
    available: (context) => context.kind === 'note' && context.path !== null ? true : null,
    async run({ path, kind }) {
      if (kind !== 'note' || !path) return;
      await api.dialogs.open({ title: noteTitle(path) + ' — Markdown board', mount(root) {
        const component = mount(MarkdownBoard, { target: root, props: { notes, path } });
        return () => { void unmount(component); };
      } });
    },
  });

  function register(id: string, title: string, keywords: string, opening: InboxDateFilter | 'calendar' | 'create' | 'inbox') {
    api.commands.register(id, { title, keywords, run: async (context) => {
      const journal = api.journal;
      await api.dialogs.open({ title: 'Tasks and Planning', mount(root, { close }) {
        const stop = planning.connect();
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

  register('tasks-planning', 'Open task planner', 'inbox due dates recurrence priority calendar agenda kanban board', 'inbox');
  register('task-calendar', 'Open task calendar', 'month journal daily weekly', 'calendar');
  register('create-task', 'Create task', 'add task checkbox inbox', 'create');
  for (const [filter, label] of [['today', 'Today'], ['upcoming', 'Upcoming'], ['overdue', 'Overdue']] as const) {
    register('tasks-' + filter, 'Open ' + label + ' tasks', 'due scheduled start date', filter);
  }

  api.settingsPages.register('preferences', { title: 'Planner settings', mount(root) {
    const component = mount(TaskSettings, { target: root, props: { project: api.project } });
    return () => { void unmount(component); };
  } });

  const rendered = new WeakSet<HTMLElement>();
  for (const surface of ['reading', 'live-preview'] as const) {
    api.markdown.registerRenderHook(surface, (root, { path }) => {
      const scope = root.closest('[data-embed-path]');
      const cleanups: Cleanup[] = [];
      for (const code of root.querySelectorAll<HTMLElement>('pre > code.language-tasks')) {
        const fallback = code.parentElement!;
        if (rendered.has(fallback) || code.closest('[data-embed-path]') !== scope) continue;
        const target = document.createElement('div');
        const stop = planning.connect();
        fallback.after(target);
        const component = mount(TaskQuery, { target, props: { planning, origin: path, source: code.textContent ?? '' } });
        rendered.add(fallback);
        fallback.hidden = true;
        cleanups.push(() => {
          void unmount(component);
          stop();
          target.remove();
          fallback.hidden = false;
          rendered.delete(fallback);
        });
      }
      if (cleanups.length) return () => cleanups.forEach((cleanup) => cleanup());
    });
  }
}
