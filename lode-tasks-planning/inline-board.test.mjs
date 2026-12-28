import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  archiveCards, cardChecked, cardLabel, cardText, cardWithText, checkCard, column,
  blockName, legacyBlockName, moveCard, parseBoard, readBoardAt, starter, writeBoard,
} from './src/inline-board.js';
import plugin from './src/commands.js';

function document(source) {
  let from = 0;
  const lines = source.split('\n').map((text, index) => {
    const line = { number: index + 1, from, to: from + text.length, text };
    from = line.to + 1;
    return line;
  });
  return { lines: lines.length, line: (index) => lines[index - 1],
    lineAt: (position) => lines.find((line) => line.to >= position), sliceString: (start, end) => source.slice(start, end) };
}

test('locates one board by position and verifies the full original text before editing', () => {
  const source = '# Plan 📌\n\n' + starter + '\n\n' + starter + '\n\nKeep this paragraph.';
  const position = source.lastIndexOf('::: ' + blockName);
  const body = starter.split('\n').slice(1, -1).join('\n');
  const { from, to } = readBoardAt(document(source), position, body);
  assert.equal(source.slice(from, to), body + '\n');
  assert.equal(readBoardAt(document(source), 0, body), undefined);
  assert.equal(readBoardAt(document(source.replaceAll('first', 'second')), position, body), undefined);
  const legacy = source.replaceAll(blockName, legacyBlockName);
  const oldPosition = legacy.lastIndexOf('::: ' + legacyBlockName);
  const oldRange = readBoardAt(document(legacy), oldPosition, body);
  assert.equal(legacy.slice(oldRange.from, oldRange.to), body + '\n');
  const empty = ':::: lode-tools.kanban/board\n::::\n';
  const start = empty.indexOf('\n') + 1;
  assert.deepEqual(readBoardAt(document(empty), 0, ''), { from: start, to: start, position: 0 });
  assert.equal(readBoardAt(document(empty.replace(/\n::::/u, '\n:::')), 0, ''), undefined);
});

test('moves multiline cards without losing details or conflating duplicate titles', () => {
  const lanes = parseBoard('## Queue\n- [ ] Same\n    [[Alpha]]\n- [X] Same\n    :: literal\n- [ ] Last\n\n## Doing');
  moveCard(lanes, 0, 1, 1);
  moveCard(lanes, 0, 1, 0, 0);
  assert.equal(writeBoard(lanes), '## Queue\n- [ ] Last\n- [ ] Same\n    [[Alpha]]\n\n## Doing\n- [X] Same\n    :: literal');
  assert.deepEqual(parseBoard(writeBoard(lanes)), lanes);
  assert.equal(cardText(lanes[1].cards[0]), 'Same\n:: literal');
});

test('archives completed cards in order and restores them without changing completion', () => {
  const lanes = parseBoard('## Queue\n- [x] First\n- [ ] Next\n- [x] Last');
  archiveCards(lanes, 0, cardChecked);
  assert.deepEqual(lanes.map((lane) => lane.cards.map(cardText)), [['Next'], ['First', 'Last']]);
  moveCard(lanes, 1, 1, 0, 0);
  checkCard(lanes[0].cards[0], false);
  assert.deepEqual(lanes.map((lane) => lane.cards.map(cardText)), [['Last', 'Next'], ['First']]);
  assert.equal(cardChecked(lanes[0].cards[0]), false);
});

test('validates column names and rejects unsupported Markdown before writing', () => {
  const lanes = parseBoard('## Queue\n- [ ] First\n## Done');
  assert.throws(() => column(lanes, ' queue '), /unique/u);
  assert.throws(() => column(lanes, 'archive'), /reserved/u);
  assert.equal(column(lanes, 'Queue', lanes[0]).cards, lanes[0].cards);
  assert.throws(() => parseBoard('## A\n## a'), /unique/u);
  assert.throws(() => parseBoard('## A\nUnrecognized paragraph'), /line 2/u);
  assert.throws(() => parseBoard('- [ ] Card before a column'), /line 1/u);
});

test('keeps links and due dates in Markdown and displays only valid date badges', () => {
  const card = cardWithText('Review [[Notes#Intro|#reference]] #docs 📅 2028-02-29 📅 2027-02-29\r\nDetails\n\n:::');
  assert.deepEqual(cardLabel(card), {
    label: 'Review [[Notes#Intro|#reference]] 📅 2027-02-29', tags: ['#docs'], due: ['2028-02-29'],
  });
  assert.deepEqual(parseBoard('## Now\n' + card.join('\n'))[0].cards[0], card);
});

test('the command appends a board without replacing Markdown and leaves the cursor outside the block', async () => {
  const existing = '## Project\n\nExisting note.\n';
  let transaction;
  const insert = plugin.commands['insert-board'];
  await insert({
    editor: {
      snapshot: async () => ({ markdown: existing }),
      applyTransaction: async (...args) => { transaction = args; },
    },
  });
  const text = '\n' + starter + '\n\n';
  const cursor = existing.length + text.length;
  assert.deepEqual(transaction, [[{ from: existing.length, to: existing.length, insert: text }], {
    ranges: [{ anchor: cursor, head: cursor }], mainIndex: 0,
  }]);
  await insert({ editor: { snapshot: async () => null }, notice: async (message) => assert.match(message, /Open a Markdown note/u) });
});
