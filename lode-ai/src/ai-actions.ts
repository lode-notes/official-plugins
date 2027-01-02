import { parser, TaskList } from '@lezer/markdown';
import { aiContextBytes, utf8Size, validEditText } from './ai-context.ts';

const taskParser = parser.configure(TaskList);
const checkbox = /^\[[ xX]\][ \t]+\S/u;
export type ActionKind = 'rename' | 'move' | 'task';

const instructions: Record<ActionKind, string> = {
  rename: 'Suggest only a new file name for the supplied file. Keep its original extension and do not include a folder. Return {"destination":"new file name"}.',
  move: 'Suggest only a destination folder for the supplied note. Return {"destination":"project-relative folder"}. Use an empty string for the project root. Do not include the note name.',
  task: 'Update one of the supplied Markdown tasks. Use its numbered ID and return {"task":1,"text":"[x] updated task text"}. Keep unchanged details, such as dates or block IDs, unless the user asks to change them. Start text with [ ], [x], or [X] and a space. Do not include a bullet or newline.',
};

export function actionQuestion(kind: ActionKind, request: string) {
  return `${instructions[kind]} Return only JSON, without prose or citations. If the request is ambiguous or does not fit the supplied target, return null.\n\nRequest:\n${request}`;
}

export function parseActionResponse(answer: string): unknown {
  const text = answer.trim();
  return JSON.parse(/^```(?:json)?\s*\n([\s\S]*?)\n```$/iu.exec(text)?.[1] ?? text);
}

export function taskActionContext(markdown: string) {
  const expected = markdown.replace(/^\ufeff/u, '').replace(/\r\n?/gu, '\n');
  const head = /^---[ \t]*\n[\s\S]*?^---[ \t]*(?:\n|$)/mu.exec(expected);
  const offset = head?.index === 0 ? head[0].length : 0;
  const items: { from: number; to: number; text: string }[] = [];
  const lines: string[] = [];
  let totalBytes = 0;
  taskParser.parse(expected.slice(offset)).iterate({
    enter(node) {
      if (node.name !== 'Task' || items.length >= 100) return;
      const from = offset + node.from;
      const end = expected.indexOf('\n', from);
      const to = end === -1 ? expected.length : end;
      const text = expected.slice(from, to);
      if (!checkbox.test(text)) return;
      const line = `${items.length + 1}. ${text}\n`;
      const bytes = utf8Size(line);
      if (totalBytes + bytes > aiContextBytes) return;
      totalBytes += bytes;
      items.push({ from, to, text });
      lines.push(line);
    },
  });
  return { expected, items, markdown: lines.join('') };
}

export function taskActionEdit(context: ReturnType<typeof taskActionContext>, data: unknown) {
  if (!data || typeof data !== 'object' || !('task' in data) || !('text' in data) ||
      typeof data.task !== 'number' || !Number.isInteger(data.task) || typeof data.text !== 'string' ||
      !validEditText(data.text) || /[\r\n\u2028\u2029]/u.test(data.text) || !checkbox.test(data.text)) return;
  const item = context.items[data.task - 1];
  if (!item || item.text === data.text || utf8Size(data.text) > 8192) return;
  const { expected } = context;
  const lineStart = expected.lastIndexOf('\n', item.from - 1) + 1;
  const prefix = expected.slice(lineStart, item.from);
  const markdown = expected.slice(0, item.from) + data.text + expected.slice(item.to);
  if (utf8Size(markdown) > 256 * 1024) return;
  const line = expected.slice(0, lineStart).split('\n').length;
  return { expected, markdown, line, before: prefix + item.text, after: prefix + data.text };
}
