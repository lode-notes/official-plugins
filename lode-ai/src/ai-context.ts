function literalPattern(text: string) {
  return text.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
}

export type SelectedAiScope = 'selection' | 'note' | 'selected-notes' | 'project-search' | 'none';
export type AiCitation = { label?: string; open?: () => Promise<void> };
export type AiSource = AiCitation & { markdown: string };
export type AiPassage = { from: number; anchor: string; anchorOffset: number; length: number };
export type AiTurn = { question: string; answer: string };
export const aiNoteLimit = 5;
export const aiContextBytes = 48 * 1024;
export const aiQuestionBytes = 8192;
const aiHistoryBytes = 32 * 1024;
const aiHistoryLimit = 6;

const encoder = new TextEncoder();
export const utf8Size = (text: string) => encoder.encode(text).byteLength;

export function aiRecentTurns(turns: readonly AiTurn[]): AiTurn[] {
  const history: AiTurn[] = [];
  let bytes = 0;
  for (const { question, answer } of turns.slice(-aiHistoryLimit).reverse()) {
    bytes += utf8Size(question) + utf8Size(answer);
    if (bytes > aiHistoryBytes) break;
    history.unshift({ question, answer });
  }
  return history;
}

export function aiReplyParts(answer: string, sources: readonly AiCitation[]) {
  return answer.split(/(?<![\[\\])(\[[1-5]\])(?![\](])/gu).map((text, index) => ({
    text,
    source: index % 2 ? sources[Number(text[1]) - 1] : undefined,
  }));
}

export function aiExcerpt(markdown: string, term: string) {
  const query = term.trim();
  const folded = markdown.toLowerCase();
  let index = folded.indexOf(query.toLowerCase());
  if (index > 0 && folded.length !== markdown.length) {
    // Lowercasing can expand a character, so map the match back to the original text.
    let position = 0;
    for (const character of markdown) {
      const width = character.toLowerCase().length;
      if (index < width) break;
      index -= width;
      position += character.length;
    }
    index = position;
  }
  // Match the case variants recognized by project search, such as both Greek sigmas.
  const searchMatch = new RegExp(literalPattern(query), 'iu').exec(markdown)?.index;
  if (searchMatch !== undefined && (index < 0 || searchMatch < index)) index = searchMatch;
  let from = Math.max(0, index - 400);
  let to = Math.min(markdown.length, from + 1800);
  if (/[\uDC00-\uDFFF]/.test(markdown[from] ?? '')) from--;
  if (/[\uDC00-\uDFFF]/.test(markdown[to] ?? '')) to++;
  const anchor = markdown.slice(from, to);
  return {
    markdown: `${from ? '…\n' : ''}${anchor}${to < markdown.length ? '\n…' : ''}`,
    passage: { from: Math.max(0, index), anchor, anchorOffset: Math.max(0, index) - from,
      length: index < 0 ? 0 : Math.min(query.length, to - index) },
  };
}
