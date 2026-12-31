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

export function researchSources(results: unknown, existing: AiSource[], open: (url: string) => Promise<void>) {
  const pages: AiSource[] = [];
  let remaining = aiContextBytes - existing.reduce((n, item) => n + utf8Size(item.markdown), 0);
  if (!Array.isArray(results)) return pages;
  const seen = new Set<string>();
  for (const item of results) {
    if (existing.length + pages.length >= aiNoteLimit || remaining < 4) break;
    if (typeof item?.url !== 'string' || typeof item.content !== 'string') continue;
    let page: URL;
    try { page = new URL(item.url); } catch { continue; }
    if (page.protocol !== 'https:' || page.username || page.password || seen.has(page.href) || page.href.length > 1024) continue;
    const markdown = Array.from(item.content.trim()).slice(0, Math.min(1500, Math.floor(remaining / 4))).join('');
    if (!markdown) continue;
    seen.add(page.href);
    remaining -= utf8Size(markdown);
    pages.push({ label: page.href, markdown, open: () => open(page.href) });
  }
  return pages;
}

export function parseMemory(raw: string | null): string[] {
  try {
    const items = JSON.parse(raw ?? '[]');
    return Array.isArray(items) ? items.filter((item): item is string =>
      typeof item === 'string' && !!item.trim() && utf8Size(item) <= 400).slice(0, 10) : [];
  } catch { return []; }
}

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
