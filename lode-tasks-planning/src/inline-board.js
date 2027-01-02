import { t } from './translate.js';

export const blockName = 'lode-tools.tasks-planning/board';
export const legacyBlockName = 'lode-tools.kanban/board';
export const archiveName = 'Archive';
const archiveKey = archiveName.toLowerCase();
const heading = /^##[ \t]+(\S.*?)\s*$/u;
const task = /^(- \[)([ xX])(\][ \t]+)(\S.*)$/u;
const fence = /^ {0,3}(:{3,12})[ \t]+(lode-tools\.(?:tasks-planning|kanban)\/board)[ \t]*$/u;

export const starter = [
  '::: ' + blockName,
  '## To do',
  '- [ ] Add your first card',
  '',
  '## In progress',
  '',
  '## Done',
  ':::',
].join('\n');

export function parseBoard(body) {
  const lanes = [];
  const names = new Set();
  let lane;
  let card;
  for (const [index, line] of body.split('\n').entries()) {
    const title = heading.exec(line)?.[1];
    if (title) {
      const key = title.toLowerCase();
      if (names.has(key)) throw new Error(t('Column names must be unique. Check line {line}.', { line: index + 1 }));
      names.add(key);
      lane = { title, heading: line, archive: key === archiveKey, cards: [] };
      lanes.push(lane);
      card = undefined;
    } else if (lane && task.test(line)) {
      card = [line];
      lane.cards.push(card);
    } else if (card && /^(?: {4}|\t)/u.test(line)) {
      card.push(line);
    } else if (line.trim()) {
      throw new Error(t('Use a column heading, checkbox card, or indented card detail on line {line}.', { line: index + 1 }));
    }
  }
  return lanes;
}

export function writeBoard(lanes) {
  return lanes.map(({ heading, cards }) => [heading, ...cards.flat()].join('\n')).join('\n\n');
}

export function readBoardAt(doc, position, expectedBody) {
  const open = doc.lineAt(position);
  const marker = fence.exec(open.text)?.[1];
  if (!marker || open.number === doc.lines) return;
  const bodyStart = open.to + 1;
  const closeNumber = open.number + Math.max(1, expectedBody.split('\n').length) + 1;
  const candidates = expectedBody ? [closeNumber] : [open.number + 1, closeNumber];
  for (const number of candidates) {
    if (number > doc.lines) continue;
    const close = doc.line(number);
    if (/^ {0,3}(:{3,12})[ \t]*$/u.exec(close.text)?.[1] !== marker) continue;
    const bodyEnd = Math.max(bodyStart, close.from - 1);
    if (doc.sliceString(bodyStart, bodyEnd) === expectedBody) return { from: bodyStart, to: close.from, position: open.from };
  }
}

export function column(lanes, title, except) {
  const name = title.trim();
  if (!name || /[\r\n]/u.test(name)) throw new Error(t('Enter a column name on one line.'));
  const key = name.toLowerCase();
  if (key === archiveKey || lanes.some((lane) => lane !== except && lane.title.toLowerCase() === key)) {
    throw new Error(t('Choose a unique column name. Archive is reserved.'));
  }
  return { title: name, heading: '## ' + name, archive: false, cards: except?.cards ?? [] };
}

export function cardText(card) {
  return [task.exec(card[0])[4], ...card.slice(1).map((line) => line.replace(/^(?: {4}|\t)/u, ''))].join('\n');
}

export function cardChecked(card) {
  return card[0][3].toLowerCase() === 'x';
}

export function cardWithText(source, original) {
  const [title, ...details] = source.replace(/\r\n?/gu, '\n').trim().split('\n');
  if (!title.trim()) throw new Error(t('Enter a title for the card.'));
  const mark = original?.[0][3] ?? ' ';
  return ['- [' + mark + '] ' + title.trimEnd(), ...details.map((line) => '    ' + line)];
}

export function checkCard(card, checked) {
  card[0] = card[0].slice(0, 3) + (checked ? 'x' : ' ') + card[0].slice(4);
}

export function moveCard(lanes, source, index, target, before = lanes[target].cards.length) {
  if (source === target && (index === before || index + 1 === before)) return;
  const [card] = lanes[source].cards.splice(index, 1);
  lanes[target].cards.splice(source === target && index < before ? before - 1 : before, 0, card);
}

export function archiveCards(lanes, source, selected) {
  const from = lanes[source];
  const cards = from.cards.filter(selected);
  if (!cards.length) return;
  let archive = lanes.find((lane) => lane.archive);
  if (!archive) {
    archive = { title: archiveName, heading: '## ' + archiveName, archive: true, cards: [] };
    lanes.push(archive);
  }
  from.cards = from.cards.filter((card) => !cards.includes(card));
  archive.cards.push(...cards);
}

export function cardLabel(card) {
  const title = cardText(card).split('\n', 1)[0];
  const due = [];
  const tags = [];
  const label = title.replace(/\[\[[^\]\n]+\]\]|(?:^|\s)(?:📅 \d{4}-\d{2}-\d{2}|#[\p{L}\p{N}_/-]+)/gu, (token) => {
    const value = token.trim();
    if (value.startsWith('#')) tags.push(value);
    else if (value.startsWith('📅')) {
      const date = value.slice(3);
      const parsed = new Date(date + 'T00:00:00Z');
      if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== date) return token;
      due.push(date);
    } else return token;
    return '';
  }).trim();
  return { label: label || title, tags: [...new Set(tags)], due: [...new Set(due)] };
}
