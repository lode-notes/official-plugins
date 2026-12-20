import { taskPriorities, type TaskPriority } from './metadata';
import type { PlanningDate } from './timeline';

export const plannerViews = { inbox: 'Inbox', calendar: 'Calendar', agenda: 'Agenda', board: 'Kanban' } as const;
export type PlannerView = keyof typeof plannerViews;
export type InboxDateFilter = 'today' | 'upcoming' | 'overdue';
export interface PlannerFilters {
  query: string;
  priority: TaskPriority | '';
  showDone: boolean;
  inboxFilter: InboxDateFilter | '';
  dependencyFilter: 'blocked' | 'unblocked' | '';
  dateMode: PlanningDate;
}
export interface SavedPlannerFilter extends PlannerFilters { name: string; view: PlannerView }
export interface TaskSettings { inbox: string; view: PlannerView; weekStart: number; savedFilters: SavedPlannerFilter[] }
export const maxPlannerFilterName = 80;
export const defaultTasks: TaskSettings = { inbox: 'Task Inbox.md', view: 'inbox', weekStart: 1, savedFilters: [] };

// Keep the same project key as the built-in planner so existing preferences are picked up.
const key = (project: string) => 'lode.built-in-settings.v1.' + JSON.stringify([project, 'tasks']);

function validFilter(value: unknown): value is SavedPlannerFilter {
  if (!value || typeof value !== 'object') return false;
  const { name, view, query, priority, showDone, inboxFilter, dependencyFilter, dateMode } = value as SavedPlannerFilter;
  return typeof name === 'string' && name.length > 0 && name.length <= maxPlannerFilterName && name === name.trim() &&
    typeof view === 'string' && Object.hasOwn(plannerViews, view) && typeof query === 'string' && typeof showDone === 'boolean' &&
    (priority === '' || taskPriorities.some(({ id }) => id === priority)) &&
    ['', 'today', 'upcoming', 'overdue'].includes(inboxFilter) && ['', 'blocked', 'unblocked'].includes(dependencyFilter) &&
    ['all', 'due', 'scheduled', 'start'].includes(dateMode);
}

function validate({ inbox, view, weekStart, savedFilters }: TaskSettings): TaskSettings {
  const path = inbox.trim();
  const validName = (name: string) => name && !/^[.]|[. ]$|[<>:"\\|?*\x00-\x1f]|^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/iu.test(name);
  if (!/\.md$/iu.test(path) || !path.split('/').every(validName)) {
    throw new Error('Enter a project-relative Markdown note path ending in .md.');
  }
  if (!Object.hasOwn(plannerViews, view) || !Number.isInteger(weekStart) || weekStart < 0 || weekStart > 6) {
    throw new Error('Choose a planner view and the first day of the week.');
  }
  const filters = new Map<string, SavedPlannerFilter>();
  if (Array.isArray(savedFilters)) {
    for (const filter of savedFilters) {
      if (validFilter(filter)) filters.set(filter.name.toLowerCase(), filter);
    }
  }
  return { inbox: path, view, weekStart, savedFilters: [...filters.values()] };
}

export function loadSettings(project: string): TaskSettings {
  try { return validate(JSON.parse(localStorage.getItem(key(project)) ?? 'null')); }
  catch { return { ...defaultTasks, savedFilters: [] }; }
}

export function saveSettings(project: string, settings: TaskSettings) {
  localStorage.setItem(key(project), JSON.stringify(validate(settings)));
}
