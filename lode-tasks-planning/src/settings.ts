export const plannerViews = { inbox: 'Inbox', calendar: 'Calendar', agenda: 'Agenda', board: 'Kanban' } as const;
export interface TaskSettings { inbox: string; view: keyof typeof plannerViews; weekStart: number }
export const defaultTasks: TaskSettings = { inbox: 'Task Inbox.md', view: 'inbox', weekStart: 1 };

// Keep the same project key as the built-in planner so existing preferences are picked up.
const key = (project: string) => 'lode.built-in-settings.v1.' + JSON.stringify([project, 'tasks']);

function validate({ inbox, view, weekStart }: TaskSettings): TaskSettings {
  const path = inbox.trim();
  const validName = (name: string) => name && !/^[.]|[. ]$|[<>:"\\|?*\x00-\x1f]|^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/iu.test(name);
  if (!/\.md$/iu.test(path) || !path.split('/').every(validName)) {
    throw new Error('Enter a project-relative Markdown note path ending in .md.');
  }
  if (!Object.hasOwn(plannerViews, view) || !Number.isInteger(weekStart) || weekStart < 0 || weekStart > 6) {
    throw new Error('Choose a planner view and the first day of the week.');
  }
  return { inbox: path, view, weekStart };
}

export function loadSettings(project: string): TaskSettings {
  try { return validate(JSON.parse(localStorage.getItem(key(project)) ?? 'null')); }
  catch { return { ...defaultTasks }; }
}

export function saveSettings(project: string, settings: TaskSettings) {
  localStorage.setItem(key(project), JSON.stringify(validate(settings)));
}
