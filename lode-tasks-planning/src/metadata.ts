import { taskDate } from './recurrence';
import { doingTaskComment } from './markdown';
import { t } from './translate.js';

export const taskStatuses = [
  { id: 'todo', label: 'To do' }, { id: 'doing', label: 'In progress' }, { id: 'done', label: 'Done' },
] as const;
export type TaskStatus = typeof taskStatuses[number]['id'] | `custom:${string}`;
export const statusLabel = (id: TaskStatus) => taskStatuses.find(s => s.id === id)?.label ?? id.slice(7);
export function displayStatus(id: TaskStatus) {
  switch (id) {
    case 'todo': return t('To do');
    case 'doing': return t('In progress');
    case 'done': return t('Done');
    default: return statusLabel(id);
  }
}
export const validState = (name: string) => /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _-]{0,47}$/u.test(name)
  && !taskStatuses.some(s => s.label.toLowerCase() === name.toLowerCase());

export function plannerStates(names: string[], tasks: readonly { status: TaskStatus }[]) {
  const ids = new Set<TaskStatus>(names.map(name => `custom:${name}` as const));
  for (const { status } of tasks) if (status.startsWith('custom:')) ids.add(status);
  return [taskStatuses[0].id, taskStatuses[1].id, ...ids, taskStatuses[2].id].map(id => ({ id, label: displayStatus(id) }));
}
export const taskPriorities = [
  { id: 'highest', get label() { return t('Highest'); }, symbol: '🔺' }, { id: 'high', get label() { return t('High'); }, symbol: '⏫' },
  { id: 'medium', get label() { return t('Medium'); }, symbol: '🔼' }, { id: 'normal', get label() { return t('Normal'); }, symbol: '' },
  { id: 'low', get label() { return t('Low'); }, symbol: '🔽' }, { id: 'lowest', get label() { return t('Lowest'); }, symbol: '⏬' },
] as const;
export type TaskPriority = typeof taskPriorities[number]['id'];

const emojiFields = { '📅': 'due', '⏳': 'scheduled', '🛫': 'start', '✅': 'completion', '➕': 'created', '🔁': 'repeat', '❌': 'cancelled' } as const;
type Field = typeof emojiFields[keyof typeof emojiFields] | 'priority' | 'assignee' | 'status' | 'spawned' | 'id' | 'dependencies' | 'extra';
export type TaskFields = Partial<Record<Field, string>>;
export interface TaskField { key: Field; value: string; from: number; to: number; raw: string; format: 'emoji' | 'inline' | 'comment' }
type Range = { from: number; to: number };
const priorityBySymbol = new Map<string, TaskPriority>(taskPriorities.filter(({ symbol }) => symbol).map(({ symbol, id }) => [symbol, id]));
const emojiByField = new Map<Field, string>(Object.entries(emojiFields).map(([mark, field]) => [field, mark]));
const tokenStart = /(?:\[(?:assignee|state)[ \t]*::[^[\]\r\n]*\]|\[(?:due|scheduled|start|completion|created|repeat|priority|cancelled)\s*::|<!--\s*lode-(?:task:|repeat)|📅|⏳|🛫|✅|➕|🔁|❌|🆔|⛔|🏁|🔺|⏫|🔼|🔽|⏬)/giu;
const blockId = /[ \t]+\^[\w-]+(?=[ \t]*$)/u;

export const validTaskId = (value: string) => /^[A-Za-z0-9_-]+$/u.test(value);

export function taskDependencyIds(value: string) {
  return value.split(',').map((id) => id.trim());
}

export function taskParts(body: string, base: number, protectedRanges: readonly Range[]) {
  const block = blockId.exec(body);
  const tailFrom = block?.index ?? body.trimEnd().length;
  const raw = body.slice(0, tailFrom);
  const positions = [...raw.matchAll(tokenStart)].filter(({ index }) =>
    (index === 0 || /[ \t]/u.test(raw[index - 1])) && !protectedRanges.some((range) => base + index >= range.from && base + index < range.to));
  const tokens: TaskField[] = [];
  for (const [position, match] of positions.entries()) {
    const from = match.index;
    const fragment = raw.slice(from, positions[position + 1]?.index).trimEnd();
    const [symbol] = match;
    const add = (key: Field, value: string, text: string, format: TaskField['format']) =>
      tokens.push({ key, value, from, to: from + text.length, raw: text, format });
    const inline = /^\[([a-z]+)\s*::\s*([^\]]*)\]/iu.exec(fragment);
    const comment = /^<!--\s*lode-(task:doing|repeat)\s*-->/u.exec(fragment);
    if (inline) {
      const key = inline[1].toLowerCase() as Field;
      const value = inline[2].trim();
      if (inline[1].toLowerCase() === 'state') {
        if (validState(value)) add('status', `custom:${value}`, inline[0], 'inline');
        continue;
      }
      const valid = key === 'assignee' || (key === 'repeat' ? Boolean(value)
        : key === 'priority' ? taskPriorities.some(({ id }) => id === value.toLowerCase()) : Boolean(taskDate(value)));
      if (valid) {
        add(key, key === 'priority' ? value.toLowerCase() : value, inline[0], 'inline');
      }
    } else if (comment) add(comment[1] === 'repeat' ? 'spawned' : 'status', comment[1] === 'repeat' ? 'yes' : 'doing', comment[0], 'comment');
    else if (priorityBySymbol.has(symbol) && fragment === symbol) {
      add('priority', priorityBySymbol.get(symbol)!, symbol, 'emoji');
    } else if (/^(?:🆔|⛔|🏁)$/u.test(symbol)) {
      const value = fragment.slice(symbol.length).trim();
      if (value) {
        const key = symbol === '🆔' ? 'id' : symbol === '⛔' && taskDependencyIds(value).every(validTaskId) ? 'dependencies' : 'extra';
        add(key, value, fragment, 'emoji');
      }
    } else {
      const key = emojiFields[symbol as keyof typeof emojiFields];
      if (key === 'repeat') {
        const value = fragment.slice(symbol.length).trim();
        if (value) add(key, value, fragment, 'emoji');
      } else if (key) {
        const date = /^\s+(\d{4}-\d{2}-\d{2})(?=\s|$)/u.exec(fragment.slice(symbol.length));
        if (date && taskDate(date[1])) add(key, date[1], symbol + date[0], 'emoji');
      }
    }
  }
  // Keep literal content intact outside task metadata, including links and formatting.
  let title = raw;
  for (const token of [...tokens].reverse()) {
    title = title.slice(0, token.from).trimEnd() + (title.slice(token.to).trimStart() ? ' ' : '') + title.slice(token.to).trimStart();
  }
  const fields: TaskFields = Object.fromEntries(tokens.map(({ key, value }) => [key, value]));
  const dependencies = tokens.filter(({ key }) => key === 'dependencies');
  if (dependencies.length > 1) {
    fields.dependencies = [...new Set(dependencies.flatMap(({ value }) => taskDependencyIds(value)))].join(', ');
  }
  const priority = taskPriorities.find(({ id }) => id === fields.priority)?.id ?? 'normal';
  return { fields, tokens, raw, tail: body.slice(tailFrom), title: title.trim(), priority };
}

export type TaskFieldUpdates = Partial<Record<Field, string | null>>;

function writeToken(key: Field, value: string | null, format: TaskField['format']) {
  if (!value) return '';
  if (key === 'status') return value === 'doing' ? doingTaskComment : `[state:: ${value.slice(7)}]`;
  if (key === 'spawned') return '<!-- lode-repeat -->';
  if (key === 'id') return '🆔 ' + value;
  if (key === 'dependencies') return '⛔ ' + value;
  if (key === 'assignee') return '[assignee:: ' + value + ']';
  if (key === 'priority') {
    if (value === 'normal') return '';
    return format === 'inline' ? '[priority:: ' + value + ']' : taskPriorities.find(({ id }) => id === value)?.symbol ?? '';
  }
  const mark = emojiByField.get(key);
  if (!mark) return '';
  return format === 'inline' ? '[' + key + ':: ' + value + ']' : mark + ' ' + value;
}

export function updateTaskParts(parts: ReturnType<typeof taskParts>, update: TaskFieldUpdates, title?: string, removeBlockId = false) {
  const keys = Object.keys(update) as Field[];
  const existing = new Set(parts.tokens.map(({ key }) => key));
  const style = parts.tokens.some((token) => token.format === 'inline' && token.key !== 'assignee' && token.key !== 'status') && !parts.tokens.some((token) => token.format === 'emoji' && emojiByField.has(token.key))
    ? 'inline' : 'emoji';
  const last = new Map(parts.tokens.map((token) => [token.key, token]));
  const tokenText = (token: TaskField) => keys.includes(token.key)
    ? last.get(token.key) === token ? writeToken(token.key, update[token.key] ?? null, token.format) : ''
    : token.raw;
  let body: string;
  if (title !== undefined) {
    body = [title, ...parts.tokens.map(tokenText)].filter(Boolean).join(' ');
  } else {
    body = parts.raw;
    for (const token of [...parts.tokens].reverse()) {
      if (!keys.includes(token.key)) continue;
      const text = tokenText(token);
      let start = token.from;
      if (!text) while (start > 0 && /[ \t]/u.test(body[start - 1])) start--;
      body = body.slice(0, start) + text + body.slice(token.to);
    }
  }
  const added = keys.filter((key) => !existing.has(key)).map((key) => writeToken(key, update[key] ?? null, style)).filter(Boolean);
  if (added.length) body = [body.trimEnd(), ...added].filter(Boolean).join(' ');
  const tail = removeBlockId ? parts.tail.replace(blockId, '') : parts.tail;
  return body + tail;
}
