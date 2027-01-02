import { utf8Size, validEditText, type AiSource } from './ai-context.ts';

const instructions = `Propose small Markdown edits to the supplied notes. Return only a JSON array (no prose or inline citations).
Each edit must have {"note":1,"before":"exact original text","after":"replacement Markdown"}.
The note number is the 1-based position in the supplied sources. Copy a nonempty, unique passage verbatim for "before".
Keep edits separate and non-overlapping. To delete a passage, use an empty "after". Return [] if no edits are needed. Propose at most 20 edits.`;

export function editQuestion(instruction: string) {
  return `${instructions}\n\nRequested edits:\n${instruction}`;
}

export type ProposedEdit = {
  path: string;
  expected: string;
  from: number;
  before: string;
  after: string;
};

export function parseEdits(answer: string, sources: readonly AiSource[]): ProposedEdit[] {
  const invalid = () => new Error('The model did not return a valid set of edits. Try asking for fewer or smaller changes.');
  const text = answer.trim();
  let data: unknown;
  try { data = JSON.parse(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(text)?.[1] ?? text); }
  catch { throw invalid(); }
  if (!Array.isArray(data) || data.length > 20) throw invalid();

  const edits: ProposedEdit[] = [];
  for (const item of data) {
    if (!Number.isInteger(item?.note) || typeof item.before !== 'string' || typeof item.after !== 'string') throw invalid();
    const source = sources[item.note - 1];
    const path = source?.label;
    if (!path) throw invalid();
    const expected = source.markdown.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    const before = item.before.replace(/\r\n?/g, '\n');
    const after = item.after.replace(/\r\n?/g, '\n');
    const from = expected.indexOf(before);
    const to = from + before.length;
    if (!before || !validEditText(before) || !validEditText(after)
      || before === after || from < 0 || expected.includes(before, from + 1)
      || edits.some((edit) => edit.path === path && edit.from < to && from < edit.from + edit.before.length)) throw invalid();
    edits.push({ path, expected, from, before, after });
  }
  return edits;
}

export function approvedNotes(edits: readonly ProposedEdit[]) {
  const updates = new Map<string, { path: string; expected: string; markdown: string }>();
  for (const { path, expected, from, before, after } of [...edits].sort((a, b) => b.from - a.from)) {
    const markdown = updates.get(path)?.markdown ?? expected;
    updates.set(path, { path, expected, markdown: markdown.slice(0, from) + after + markdown.slice(from + before.length) });
  }
  const notes = [...updates.values()];
  if (notes.some(({ markdown }) => utf8Size(markdown) > 256 * 1024)) throw new Error('An edited note is too large to apply.');
  return notes;
}
