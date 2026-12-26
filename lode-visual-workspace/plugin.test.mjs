import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardColumns } from './src/notes.ts';
import { boundsFor, edgeGeometry, fitView } from './src/scene.ts';
import { exploreGraph, graphDistances, graphNodeColors, graphNodeKinds, graphPluginLayout } from './src/graph.ts';
import { cardGeometry, openCanvasDraft, readCanvasDocument, saveCanvasDraft, writeCanvasDocument } from './src/canvas-document.ts';
import { arrangeCards, connectedSelection, copyScene, frameCards } from './src/canvas-arrange.ts';

test('canvas editing preserves unknown records, extension fields, ordering, and file subpaths', () => {
  const raw = { appMetadata: { layout: 'custom' }, nodes: [
    { id: 'group', type: 'group', x: -80, y: -90, width: 600, height: 400, background: 'image.png' },
    { id: 'future', type: 'future-kind', fields: [false, 42] },
    { id: 'file', type: 'file', x: -40, y: 50, width: 180, height: 90, file: 'Notes/Plan.md', subpath: '#^first', color: '4', plugin: { key: 'stay' } },
    { id: 'duplicate', type: 'text', x: 0, y: 0, width: 1, height: 1 },
    { id: 'duplicate', type: 'future-kind' },
  ], edges: [
    { id: 'valid', fromNode: 'group', toNode: 'file', toEnd: 'none', color: '1', styleAttributes: { path: 'keep' } },
    { id: 'hidden', fromNode: 'file', toNode: 'future', preview: false },
  ] };
  const document = readCanvasDocument('\uFEFF' + JSON.stringify(raw, null, '\t').replaceAll('\n', '\r\n') + '\r\n');
  assert.deepEqual(document.originals.cards.map(({ id }) => id), ['group', 'file']);
  assert.deepEqual(document.originals.connections.map(({ id }) => id), ['valid']);
  const moved = cardGeometry(document.originals.cards[1], -102.6, 72, 198, 90);
  const text = writeCanvasDocument(document, { ...document.originals, cards: [document.originals.cards[0], moved] });
  assert.ok(text.startsWith('\uFEFF{\r\n\t') && text.endsWith('\r\n'));
  assert.deepEqual(JSON.parse(text.slice(1)), { ...raw, nodes: raw.nodes.map((node) => node.id === 'file'
    ? { ...node, x: -103, y: 72, width: 198 } : node) });
  const deleted = JSON.parse(writeCanvasDocument(document, { cards: document.originals.cards.slice(0, 1), connections: [] }).slice(1));
  assert.deepEqual(deleted.nodes, raw.nodes.filter(({ id }) => id !== 'file'));
  assert.deepEqual(deleted.edges, []);
  assert.equal(writeCanvasDocument(readCanvasDocument('{"extra":true}'), { cards: [], connections: [] }), '{"extra":true}');
});

test('canvas copies retain fields, spacing and internal connections at the coordinate limit', () => {
  const raw = { nodes: [
    { id: 'file', type: 'file', x: 10_000_000, y: 20.5, width: 150, height: 100, file: 'Plan.md', subpath: '#Plan', color: '4', plugin: { key: 'stay' } },
    { id: 'text', type: 'text', x: 9_999_820.5, y: -50, width: 200, height: 100, text: 'First' },
  ], edges: [{ id: 'edge', fromNode: 'file', toNode: 'text' }] };
  const document = readCanvasDocument(JSON.stringify(raw));
  const copies = copyScene(document.originals);
  assert.equal(new Set([...raw.nodes, ...copies.cards].map(({ id }) => id)).size, 4);
  assert.notEqual(copies.connections[0].id, raw.edges[0].id);
  const scene = { cards: [...document.originals.cards, ...copies.cards], connections: [...raw.edges, ...copies.connections] };
  const saved = readCanvasDocument(writeCanvasDocument(document, scene)).originals;
  assert.deepEqual(saved, {
    cards: [...raw.nodes, ...raw.nodes.map((card, index) => ({
      ...card, id: copies.cards[index].id, x: card.x - 24, y: card.y + 24,
    }))],
    connections: [...raw.edges, { id: copies.connections[0].id, fromNode: copies.cards[0].id, toNode: copies.cards[1].id }],
  });
});

test('canvas arrangements respect mixed card sizes and groups copy only enclosed cards and their internal links', () => {
  const first = { id: 'a', type: 'text', x: 0, y: 0, width: 120, height: 80 };
  const second = { id: 'b', type: 'file', x: 150, y: 70, width: 80, height: 100 };
  const third = { id: 'c', type: 'link', x: 400, y: 160, width: 140, height: 40 };
  const cards = [first, second, third];
  assert.deepEqual(arrangeCards(cards, 'right').map(({ x, width }) => x + width), [540, 540, 540]);
  assert.deepEqual(arrangeCards(cards, 'space-x').map(({ x }) => x), [0, 220, 400]);
  assert.deepEqual(arrangeCards(cards, 'row').map(({ x, y }) => [x, y]), [[0, 0], [144, 0], [248, 0]]);
  assert.deepEqual(arrangeCards(cards, 'grid').map(({ x, y }) => [x, y]), [[0, 0], [164, 0], [0, 124]]);
  const group = { id: 'group', type: 'group', ...frameCards([first, second]), background: 'cover.png' };
  const internal = { id: 'inside', fromNode: 'a', toNode: 'b', label: 'Next', fromSide: 'left' };
  const external = { id: 'outside', fromNode: 'a', toNode: 'c' };
  const picked = connectedSelection({ cards: [group, ...cards], connections: [internal, external] }, [group]);
  assert.deepEqual(picked, { cards: [group, first, second], connections: [internal] });
  const copies = copyScene(picked, { x: 300, y: 100 });
  assert.equal(copies.cards[0].background, 'cover.png');
  assert.deepEqual(copies.connections, [{
    ...internal, id: copies.connections[0].id, fromNode: copies.cards[1].id, toNode: copies.cards[2].id,
  }]);
});

test('canvas autosave serializes edits and keeps the draft after a file conflict', async () => {
  const source = new TextEncoder().encode('{"nodes":[],"edges":[]}');
  const card = { id: 'card', type: 'text', text: 'First', x: 0, y: 0, width: 150, height: 100 };
  let stamp = 1;
  const writes = [];
  const files = {
    stat: async (path) => ({ path, size: source.length, stamp: String(stamp) }),
    read: async () => source,
    async replace(file, blob) {
      assert.equal(file.stamp, String(stamp));
      writes.push(JSON.parse(await blob.text()));
      return { ...file, size: blob.size, stamp: String(++stamp) };
    },
  };
  const draft = await openCanvasDraft(files, 'Planning.canvas', new AbortController().signal);
  draft.scene = { cards: [card], connections: [] };
  const saving = saveCanvasDraft(files, draft);
  draft.scene = { ...draft.scene, cards: [{ ...card, text: 'Latest' }] };
  assert.equal(saveCanvasDraft(files, draft), saving);
  await saving;
  assert.deepEqual(writes.map(({ nodes }) => nodes[0].text), ['First', 'Latest']);
  assert.equal(draft.saved, draft.scene);
  stamp += 1;
  draft.scene = { ...draft.scene, cards: [{ ...card, text: 'Unsaved' }] };
  await assert.rejects(saveCanvasDraft(files, draft));
  assert.equal(draft.pending, undefined);
  assert.equal(draft.saved.cards[0].text, 'Latest');
  assert.equal(draft.scene.cards[0].text, 'Unsaved');
});

test('the property board groups scalar values and keeps ungrouped notes', () => {
  const property = (name, type, input) => ({ name, value: { type, input } });
  const rows = [
    { path: 'Work/Draft.md', fields: [property('status', 'text', 'In progress'), property('reviewed', 'checkbox', 'false')] },
    { path: 'Work/Sent.md', fields: [property('status', 'text', 'Done'), property('reviewed', 'checkbox', 'true')] },
    { path: 'Work/Unsorted.md', fields: [property('status', 'list', 'Done, Wait')] },
    { path: 'Other/Note.md', fields: [] },
  ];
  const labels = (field, query) => boardColumns(rows, field, query).map(([key, cards]) => [key, cards.map(({ path }) => path)]);
  assert.deepEqual(labels('status', ''), [
    ['Done', ['Work/Sent.md']], ['In progress', ['Work/Draft.md']], [null, ['Work/Unsorted.md', 'Other/Note.md']],
  ]);
  assert.deepEqual(labels('reviewed', 'draft'), [['false', ['Work/Draft.md']]]);
});

test('Canvas camera fits signed positions and preserves edge ports', () => {
  const group = { x: -500, y: -100, width: 1100, height: 500 };
  const from = { x: -400, y: 0, width: 250, height: 150 };
  const to = { x: 100, y: 10, width: 250, height: 170 };
  const edge = { fromSide: 'right', toSide: 'left' };
  const bounds = boundsFor([group, from, to]);
  assert.deepEqual(bounds, group);
  assert.deepEqual(fitView(bounds, 598, 298), { x: 274, y: 74, scale: .5 });
  assert.match(edgeGeometry(edge, from, to).path, /^M -150 75 C .+ 100 95$/);
});

test('graph filters and layouts use the shared graph snapshot and registered extensions', () => {
  const paths = ['Home.md', 'Plan.md', 'Review.md', 'Isolated.md', 'Assets/Chart.png', 'Unused.pdf'];
  const nodes = new Map(paths.map((path) => [path, { id: path, path, label: path, kind: path.endsWith('.md') ? 'note' : 'attachment' }]));
  nodes.set('tag:plan', { id: 'tag:plan', tag: 'plan', label: '#plan', kind: 'tag' });
  const edges = [
    ['Home.md', 'Plan.md'], ['Review.md', 'Plan.md'], ['Review.md', 'Assets/Chart.png'], ['Home.md', 'tag:plan'],
  ].map(([from, to], i) => ({ id: String(i), from, to, toArrow: i !== 3 }));
  const neighbors = new Map([...nodes.keys()].map((id) => [id, new Set()]));
  for (const { from, to } of edges) {
    neighbors.get(from).add(to);
    neighbors.get(to).add(from);
  }
  const graph = { nodes, edges, neighbors };
  const defaults = { filter: '', orphans: 'all', hops: 1 };
  assert.deepEqual([...graphDistances(graph, 'Home.md', 1)], [['Home.md', 0], ['Plan.md', 1], ['tag:plan', 1]]);
  const view = exploreGraph(graph, { ...defaults, center: 'Home.md', hops: 2 });
  assert.equal(view.visible.has('Assets/Chart.png'), false);
  assert.ok(view.edges.some(({ from, to }) => from === 'Review.md' && to === 'Plan.md'));
  assert.deepEqual([...exploreGraph(graphNodeKinds(graph, false, false), { ...defaults, orphans: 'only' }).visible], ['Isolated.md']);
  const primary = graphNodeColors(graph, view.nodes, new Map([['Review.md', '#11aa00']]), [
    { id: 'accent', color: (node) => node.id === 'Plan.md' ? '#225588' : node.id === 'Home.md' ? '#ffee44' : null },
  ]);
  assert.equal(primary.get('Review.md'), '#11aa00');
  assert.equal(primary.get('Plan.md'), '#225588');
  assert.equal(primary.get('Home.md'), '#ffee44');
  const layout = graphPluginLayout(graph, view.nodes, view.edges, {
    id: 'column', title: 'Column',
    layout({ center, nodes, edges }) {
      assert.equal(center, 'Home.md');
      assert.equal(edges.find(({ to }) => to === 'tag:plan').directed, false);
      return nodes.map(({ id }, i) => ({ id, x: 42, y: i * 55 }));
    },
  }, 'Home.md');
  assert.deepEqual(layout.map(({ x }) => x), [42, 42, 42, 42]);
});
