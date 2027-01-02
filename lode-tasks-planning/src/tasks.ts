import { frontmatter, inlineTagAt, isMarkdown, markdownParser, tagKey, templateDate } from './markdown';
import { t } from './translate.js';
import { taskDependencyIds, taskParts, updateTaskParts, validTaskId } from './metadata';
import type { TaskFieldUpdates, TaskPriority, TaskStatus } from './metadata';
import { nextOccurrence, parseRepeat, taskDate } from './recurrence';
import type { TaskDates } from './recurrence';

export { blockedTasks } from './dependencies';

export type TaskDateField = keyof TaskDates;

export interface PlannedTask {
  path: string;
  source: string;
  line: string;
  from: number;
  to: number;
  marker: number;
  itemEnd: number;
  content: number;
  title: string;
  checked: boolean;
  status: TaskStatus;
  priority: TaskPriority;
  assignee?: string;
  due?: string;
  scheduled?: string;
  start?: string;
  repeat?: string;
  completed?: string;
  tags: readonly string[];
  parts: ReturnType<typeof taskParts>;
}

export function scanTasks(path: string, source: string) {
  const results: PlannedTask[] = [];
  if (!/\[[ xX]\]/u.test(source)) return results;
  const start = frontmatter(source)?.end ?? 0;
  markdownParser.parse(source.slice(start)).iterate({ enter(node) {
    if (node.name !== 'Task' && node.name !== 'Paragraph') return;
    const parent = node.node.parent;
    if (parent?.name !== 'ListItem') return;
    const blank = node.name === 'Paragraph' && node.node.prevSibling?.name === 'ListMark' &&
      /^\[[ xX]\][ \t]*$/u.test(source.slice(start + node.from, start + node.to));
    if (node.name !== 'Task' && !blank) return;
    const marker = start + node.from + 1;
    const from = source.lastIndexOf('\n', marker - 1) + 1;
    const end = source.indexOf('\n', marker);
    const to = end < 0 ? source.length : source[end - 1] === '\r' ? end - 1 : end;
    const line = source.slice(from, to);
    const afterMarker = source.slice(marker + 2, to);
    const content = marker + 2 + /^[ \t]*/u.exec(afterMarker)![0].length;
    const protectedRanges: { from: number; to: number }[] = [];
    node.node.cursor().iterate((child) => {
      if (start + child.from >= to) return false;
      if (!['InlineCode', 'Link', 'Image', 'Autolink', 'URL'].includes(child.name)) return;
      if (child.name === 'Link' && /^\[[a-z]+\s*::[^\]]*\]$/iu.test(source.slice(start + child.from, start + child.to))) return false;
      protectedRanges.push({ from: start + child.from, to: start + child.to });
      return false;
    });
    const body = source.slice(content, to);
    const parts = taskParts(body, content, protectedRanges);
    const tags = new Set<string>();
    for (const { index } of body.matchAll(/#/gu)) {
      if (protectedRanges.some((range) => content + index >= range.from && content + index < range.to) ||
          parts.tokens.some((token) => index >= token.from && index < token.to) || index >= parts.raw.length) continue;
      const tag = inlineTagAt(body.slice(index), body[index - 1]);
      if (tag) tags.add(tagKey(tag.name));
    }
    const checked = source[marker] !== ' ';
    const { assignee, due, scheduled, start: earliest, repeat, completion } = parts.fields;
    results.push({ path, source, line, from, to, marker, content, itemEnd: start + parent.to,
      title: parts.title, checked, status: checked ? 'done' : (parts.fields.status as TaskStatus) ?? 'todo',
      priority: parts.priority, assignee, due, scheduled, start: earliest, repeat, completed: completion, tags: [...tags], parts });
  } });
  return results;
}

export class TaskIndex {
  private notes = new Map<string, { source: string; tasks: PlannedTask[] }>();

  read(documents: readonly { path: string; source?: string }[]) {
    const next = new Map<string, { source: string; tasks: PlannedTask[] }>();
    for (const { path, source } of documents) {
      if (source === undefined || !isMarkdown(path)) continue;
      const cached = this.notes.get(path);
      next.set(path, cached?.source === source ? cached : { source, tasks: scanTasks(path, source) });
    }
    this.notes = next;
    return [...next.values()].flatMap(({ tasks }) => tasks);
  }
}

export interface CardDetails {
  priority: TaskPriority;
  due?: string;
  assignee?: string;
}

export interface TaskDetails extends TaskDates, CardDetails {
  title: string;
  repeat?: string;
  id?: string;
  dependencies?: string;
}

export interface TaskEdit { from: number; to: number; insert: string }

const mark = (status: TaskStatus) => status === 'done' ? 'x' : ' ';

function cardFields({ priority, due, assignee }: CardDetails, previous?: PlannedTask): TaskFieldUpdates {
  if (due && !taskDate(due)) throw new Error(t('Use a valid due date.'));
  const next = assignee?.trim();
  const fields: TaskFieldUpdates = { priority, due: due || null };
  if (next !== undefined && next !== (previous?.assignee ?? '')) {
    if (/[\r\n[\]]/u.test(next)) throw new Error(t('Enter an assignee on one line without square brackets.'));
    fields.assignee = next || null;
  }
  return fields;
}

function detailsFields(details: TaskDetails, previous?: PlannedTask) {
  const { title, scheduled, start, repeat, id, dependencies } = details;
  if (!title.trim() || /[\r\n]/u.test(title)) throw new Error(t('Enter a task title on one line.'));
  if ([scheduled, start].some((value) => value && !taskDate(value))) throw new Error(t('Use valid task dates.'));
  if (repeat && repeat.trim() !== previous?.repeat?.trim() && !parseRepeat(repeat)) {
    throw new Error(t('Use a supported repeat rule, such as “every week” or “every 2 months”.'));
  }
  const fields: TaskFieldUpdates = { ...cardFields(details, previous), scheduled: scheduled || null, start: start || null, repeat: repeat?.trim() || null };
  const nextId = id?.trim();
  const nextDependencies = dependencies?.trim();
  const previousId = previous?.parts.fields.id ?? '';
  const previousDependencies = previous?.parts.fields.dependencies ?? '';
  if (nextId !== undefined && nextId !== previousId) {
    if (nextId && !validTaskId(nextId)) throw new Error(t('Use letters, numbers, hyphens, or underscores in a task ID.'));
    fields.id = nextId || null;
  }
  if (nextDependencies !== undefined && nextDependencies !== previousDependencies) {
    const ids = nextDependencies ? taskDependencyIds(nextDependencies) : [];
    if (ids.some((value) => !validTaskId(value))) throw new Error(t('Enter prerequisite task IDs separated by commas.'));
    fields.dependencies = [...new Set(ids)].join(', ') || null;
  }
  if ('id' in fields || 'dependencies' in fields) {
    const effectiveId = nextId ?? previousId;
    if (effectiveId && taskDependencyIds(nextDependencies ?? previousDependencies).includes(effectiveId)) {
      throw new Error(t('A task cannot depend on itself.'));
    }
  }
  return fields;
}

function buildLine(task: PlannedTask, status: TaskStatus, updates: TaskFieldUpdates, title?: string, newOccurrence = false) {
  const body = updateTaskParts(task.parts, updates, title, newOccurrence);
  const marker = task.marker - task.from;
  const checkbox = status === task.status ? task.line[marker] : mark(status);
  const prefix = task.line.slice(0, marker) + checkbox + task.line.slice(marker + 1, task.content - task.from);
  return prefix + (body && !/[ \t]$/u.test(prefix) ? ' ' : '') + body;
}

export function applyTaskEdits(source: string, edits: readonly TaskEdit[]) {
  let next = source;
  for (const { from, to, insert } of [...edits].reverse()) next = next.slice(0, from) + insert + next.slice(to);
  return next;
}

function lineEdit(task: PlannedTask, line: string): TaskEdit[] {
  return line === task.line ? [] : [{ from: task.from, to: task.to, insert: line }];
}

function editFields(task: PlannedTask, fields: TaskFieldUpdates, title?: string) {
  const fromTask = { ...task.parts.fields, ...task, repeat: task.repeat?.trim() };
  const updates: TaskFieldUpdates = {};
  for (const key of Object.keys(fields) as (keyof TaskFieldUpdates)[]) {
    if (fields[key] !== (fromTask[key] ?? null)) updates[key] = fields[key];
  }
  if (!title && !Object.keys(updates).length) return [];
  return lineEdit(task, buildLine(task, task.status, updates, title));
}

export function editTaskDetails(task: PlannedTask, details: TaskDetails) {
  const title = details.title.trim();
  return editFields(task, detailsFields(details, task), title === task.title ? undefined : title);
}

export function editTaskCard(task: PlannedTask, details: CardDetails) {
  return editFields(task, cardFields(details, task));
}

export function moveTaskDate(task: PlannedTask, field: TaskDateField, date: string): TaskEdit[] {
  if (task[field] === date || !taskDate(date)) return [];
  const token = task.parts.tokens.findLast((item) => item.key === field);
  if (!token) return [];
  const from = task.content + token.from + token.raw.indexOf(token.value);
  return [{ from, to: from + token.value.length, insert: date }];
}

export function newTaskLine(details: TaskDetails) {
  const fields = detailsFields(details);
  const title = details.title.trim();
  return '- [ ] ' + updateTaskParts(taskParts('', 0, []), fields, title);
}

export function changeTaskStatus(task: PlannedTask, status: TaskStatus, today = templateDate(new Date())): TaskEdit[] {
  if (task.status === status) return [];
  const done = status === 'done';
  const updates: TaskFieldUpdates = { completion: done ? today : null, status: done || status === 'todo' ? null : status };
  const repeat = done && task.repeat && !task.parts.fields.spawned ? nextOccurrence(task, task.repeat, today) : undefined;
  if (repeat) updates.spawned = 'yes';
  const edits = lineEdit(task, buildLine(task, status, updates));
  if (repeat) {
    const line = buildLine(task, 'todo', { ...repeat, completion: null, cancelled: null, status: null, spawned: null, id: null }, undefined, true);
    const afterLine = task.source.indexOf('\n', Math.max(task.to, task.itemEnd));
    const crlf = afterLine < 0 ? task.source.includes('\r\n') : task.source[afterLine - 1] === '\r';
    const insertAt = afterLine < 0 ? task.source.length : afterLine - (crlf ? 1 : 0);
    edits.push({ from: insertAt, to: insertAt, insert: (crlf ? '\r\n' : '\n') + line });
  }
  return edits;
}

export function planTaskEdit(source: string, offset: number, status: TaskStatus, cycle?: { label?: string }, names: string[] = [], doneLabel = 'Done') {
  const task = scanTasks('', source).find((item) => item.marker === offset);
  if (!task) return;
  if (cycle && (task.status === 'doing' || task.status.startsWith('custom:'))) {
    const current = names.indexOf(task.status.slice(7));
    const next = task.status === 'doing' ? names[0] : current >= 0 ? names[current + 1] : undefined;
    if (next) {
      status = `custom:${next}`;
      cycle.label = next;
    } else if (task.status !== 'doing') {
      status = 'done';
      cycle.label = doneLabel;
    }
  }
  return changeTaskStatus(task, status);
}
