import { taskPriorities, validState, type TaskPriority, type TaskStatus } from './metadata';
import { t } from './translate.js';
import type { PlanningDate } from './timeline';

export const plannerViews = {
  get inbox() { return t('Inbox'); },
  get calendar() { return t('Calendar'); },
  get agenda() { return t('Agenda'); },
  get board() { return t('Kanban'); },
};
export const planningDates = {
  get all() { return t('All dates'); },
  get due() { return t('Due dates'); },
  get scheduled() { return t('Scheduled dates'); },
  get start() { return t('Start dates'); },
} satisfies Record<PlanningDate, string>;
export const agendaRanges = [7, 30] as const;
export type PlannerView = keyof typeof plannerViews;
export type InboxDateFilter = 'today' | 'upcoming' | 'overdue';
export interface PlannerFilters {
  status?: TaskStatus | '';
  query: string;
  priority: TaskPriority | '';
  showDone: boolean;
  inboxFilter: InboxDateFilter | '';
  dependencyFilter: 'blocked' | 'unblocked' | '';
  dateMode: PlanningDate;
}
export interface SavedPlannerFilter extends PlannerFilters { name: string; view: PlannerView }
export interface TaskSettings {
  states: string[];
  inbox: string;
  view: PlannerView;
  weekStart: number;
  showDone: boolean;
  dateMode: PlanningDate;
  agendaLength: (typeof agendaRanges)[number];
  savedFilters: SavedPlannerFilter[];
}
export const maxPlannerFilterName = 80;
export const defaultTasks: TaskSettings = {
  states: [],
  inbox: 'Task Inbox.md', view: 'inbox', weekStart: 1, showDone: false, dateMode: 'all', agendaLength: 7, savedFilters: [],
};

// Keep the same project key as the built-in planner so existing preferences are picked up.
const key = (project: string) => 'lode.built-in-settings.v1.' + JSON.stringify([project, 'tasks']);

function validFilter(value: unknown): value is SavedPlannerFilter {
  if (!value || typeof value !== 'object') return false;
  const { name, view, query, priority, showDone, inboxFilter, dependencyFilter, dateMode } = value as SavedPlannerFilter;
  return typeof name === 'string' && name.length > 0 && name.length <= maxPlannerFilterName && name === name.trim() &&
    typeof view === 'string' && Object.hasOwn(plannerViews, view) && typeof query === 'string' && typeof showDone === 'boolean' &&
    (priority === '' || taskPriorities.some(({ id }) => id === priority)) &&
    ['', 'today', 'upcoming', 'overdue'].includes(inboxFilter) && ['', 'blocked', 'unblocked'].includes(dependencyFilter) &&
    typeof dateMode === 'string' && Object.hasOwn(planningDates, dateMode);
}

function validate({ inbox, view, weekStart, showDone, dateMode, agendaLength, savedFilters, states }: TaskSettings): TaskSettings {
  const path = inbox.trim();
  const validName = (name: string) => name && !/^[.]|[. ]$|[<>:"\\|?*\x00-\x1f]|^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/iu.test(name);
  if (!/\.md$/iu.test(path) || !path.split('/').every(validName)) {
    throw new Error(t('Enter a project-relative Markdown note path ending in .md.'));
  }
  if (!Object.hasOwn(plannerViews, view) || !Number.isInteger(weekStart) || weekStart < 0 || weekStart > 6) {
    throw new Error(t('Choose a planner view and the first day of the week.'));
  }
  const filters = new Map<string, SavedPlannerFilter>();
  if (Array.isArray(savedFilters)) {
    for (const filter of savedFilters) {
      if (validFilter(filter)) filters.set(filter.name.toLowerCase(), filter);
    }
  }
  return {
    states: Array.isArray(states) ? states.filter(name => typeof name === 'string' && validState(name)) : [],
    inbox: path, view, weekStart, showDone: showDone === true,
    dateMode: typeof dateMode === 'string' && Object.hasOwn(planningDates, dateMode) ? dateMode : defaultTasks.dateMode,
    agendaLength: agendaRanges.includes(agendaLength) ? agendaLength : defaultTasks.agendaLength,
    savedFilters: [...filters.values()],
  };
}

export function loadSettings(project: string): TaskSettings {
  try { return validate(JSON.parse(localStorage.getItem(key(project)) ?? 'null')); }
  catch { return { ...defaultTasks, savedFilters: [] }; }
}

export function saveSettings(project: string, settings: TaskSettings) {
  localStorage.setItem(key(project), JSON.stringify(validate(settings)));
}
