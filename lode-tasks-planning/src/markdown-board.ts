import { parseDocument } from 'yaml';
import { frontmatter, markdownParser } from './markdown';

export interface CardPosition { lane: number; index: number }

interface BoardCard {
  from: number;
  to: number;
  marker: number;
  checked: boolean;
  text: string;
}

interface BoardLane {
  title: string;
  complete: boolean;
  end: number;
  cards: BoardCard[];
}

export interface MarkdownBoard {
  source: string;
  lanes: BoardLane[];
}

export function parseMarkdownBoard(source: string): MarkdownBoard | undefined {
  const header = frontmatter(source);
  if (!header) return;
  const yaml = parseDocument(header.text, { logLevel: 'silent' });
  if (yaml.errors.length || !['basic', 'board', 'list', 'table'].includes(yaml.get('kanban-plugin') as string)) return;

  const lanes: BoardLane[] = [];
  const body = source.slice(header.end);
  const tree = markdownParser.parse(body);
  let lane: BoardLane | undefined;
  for (let block = tree.topNode.firstChild; block; block = block.nextSibling) {
    const raw = body.slice(block.from, block.to);
    const end = header.end + block.to - Number(raw.endsWith('\r'));
    if (/^ {0,3}%%\s*kanban:settings\b/u.test(raw)) break;
    // The archive divider precedes a heading whose label can be localized.
    if (block.name === 'HorizontalRule' && /^ {0,3}\*\*\*[ \t\r]*$/u.test(raw) && block.nextSibling?.name === 'ATXHeading2') break;
    if (block.name === 'ATXHeading2') {
      const title = raw.trim().replace(/^##\s*/u, '').replace(/(?:^|\s+)#+$/u, '');
      lane = { title: title || 'Untitled column', complete: false, end, cards: [] };
      lanes.push(lane);
      continue;
    }
    if (block.name === 'ATXHeading1' || block.name === 'SetextHeading1' || block.name === 'HorizontalRule') lane = undefined;
    if (!lane) continue;
    lane.end = end;
    if (block.name === 'Paragraph' && raw.trim() === '**Complete**') lane.complete = true;
    if (block.name !== 'BulletList') continue;

    for (let item = block.firstChild; item; item = item.nextSibling) {
      if (item.name !== 'ListItem') continue;
      const from = header.end + item.from;
      const raw = body.slice(item.from, item.to);
      const prefix = /^[-+*][ \t]+\[([ xX])\](?=[ \t\r\n]|$)[ \t]*/u.exec(raw);
      if (!prefix) continue;
      const to = header.end + item.to - Number(raw.endsWith('\r'));
      const marker = from + prefix[0].indexOf('[') + 1;
      lane.cards.push({ from, to, marker, checked: prefix[1] !== ' ', text: source.slice(from + prefix[0].length, to) });
    }
  }
  return { source, lanes };
}

/** Insert before the destination index, or after the last card when the index equals the lane length. */
export function moveBoardCard(board: MarkdownBoard, from: CardPosition, to: CardPosition) {
  const { source, lanes } = board;
  const origin = lanes[from.lane];
  const destination = lanes[to.lane];
  const card = origin?.cards[from.index];
  if (!card || !destination || to.index < 0 || to.index > destination.cards.length) return source;
  if (origin === destination && (to.index === from.index || to.index === from.index + 1)) return source;

  const eol = /\r?\n/u.exec(source)?.[0] ?? '\n';
  let content = source.slice(card.from, card.to);
  const checked = destination.complete || (!origin.complete && card.checked);
  if (origin !== destination && card.checked !== checked) {
    const offset = card.marker - card.from;
    content = content.slice(0, offset) + (checked ? 'x' : ' ') + content.slice(offset + 1);
  }

  const next = destination.cards[to.index];
  const last = destination.cards.at(-1);
  const at = next?.from ?? last?.to ?? destination.end;
  // Leave surrounding whitespace in place, including whether the file ends with a newline.
  const insert = next ? content + eol : eol + (last ? '' : eol) + content;
  const atEnd = card.to === source.length;
  const cutFrom = atEnd ? source.slice(0, card.from).replace(/[\r\n]+$/u, '').length : card.from;
  const cutTo = atEnd ? card.to : card.to + (source[card.to] === '\r' ? 2 : 1);
  if (at <= cutFrom) return source.slice(0, at) + insert + source.slice(at, cutFrom) + source.slice(cutTo);
  return source.slice(0, cutFrom) + source.slice(cutTo, at) + insert + source.slice(at);
}
