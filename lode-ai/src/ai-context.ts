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
// JSON escapes can produce isolated UTF-16 surrogates. In Unicode mode a
// complete pair is a single code point outside the surrogate range.
export const validEditText = (text: string) => !/[\0\uD800-\uDFFF]/u.test(text);

export function researchSources(results: unknown, existing: AiSource[], open: (url: string) => Promise<void>) {
  const pages: AiSource[] = [];
  let remaining = aiContextBytes - existing.reduce((n, item) => n + utf8Size(item.markdown), 0);
  if (!Array.isArray(results)) return pages;
  const seen = new Set<string>();
  for (const item of results) {
    if (existing.length + pages.length >= aiNoteLimit || remaining <= 0) break;
    if (typeof item?.url !== 'string' || typeof item.content !== 'string') continue;
    let page: URL;
    try { page = new URL(item.url); } catch { continue; }
    if (page.protocol !== 'https:' || page.username || page.password || seen.has(page.href) || page.href.length > 1024) continue;
    const excerpt = Array.from(item.content.trim().slice(0, 3000)).slice(0, 1500).join('');
    const { read, written } = encoder.encodeInto(excerpt, new Uint8Array(Math.min(remaining, 6000)));
    const markdown = excerpt.slice(0, read);
    if (!markdown) continue;
    seen.add(page.href);
    remaining -= written;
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
  const needle = query.toLowerCase();
  let index = folded.indexOf(needle);
  let length = needle.length;
  if (index >= 0 && length && folded.length !== markdown.length) {
    // Map both boundaries back to the original characters after case expansion.
    const start = index;
    const end = start + length;
    let offset = 0;
    let position = 0;
    for (const character of markdown) {
      const next = offset + character.toLowerCase().length;
      if (offset <= start && start < next) index = position;
      offset = next;
      position += character.length;
      if (offset >= end) {
        length = position - index;
        break;
      }
    }
  }
  // Match the case variants recognized by project search, such as both Greek sigmas.
  const searchMatch = new RegExp(literalPattern(query), 'iu').exec(markdown);
  if (searchMatch && (index < 0 || searchMatch.index <= index)) {
    index = searchMatch.index;
    length = searchMatch[0].length;
  }
  let from = Math.max(0, index - 400);
  let to = Math.min(markdown.length, from + 1800);
  if (/[\uDC00-\uDFFF]/.test(markdown[from] ?? '')) from--;
  if (/[\uDC00-\uDFFF]/.test(markdown[to] ?? '')) to++;
  const anchor = markdown.slice(from, to);
  return {
    markdown: `${from ? '…\n' : ''}${anchor}${to < markdown.length ? '\n…' : ''}`,
    passage: { from: Math.max(0, index), anchor, anchorOffset: Math.max(0, index) - from,
      length: index < 0 ? 0 : Math.min(length, to - index) },
  };
}
