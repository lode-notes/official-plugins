import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GFM, parser } from '@lezer/markdown';
import { indexTitles, localDay, noteFindings, scanIndex } from './src/findings.js';

const markdown = parser.configure(GFM);
const path = 'Source.md';
const titles = indexTitles([
  { path, title: 'Source' },
  { path: 'Alpha.md', title: 'Alpha' },
  { path: 'Alpha Plan.md', title: 'Alpha Plan' },
  { path: 'Bravo.md', title: 'Bravo' },
  { path: 'Already Linked.md', title: 'Already Linked' },
  { path: 'folder/Duplicate.md', title: 'Duplicate' },
  { path: 'Duplicate.md', title: 'duplicate' },
]);
const parse = (source) => ({ bodyStart: 0, tree: markdown.parse(source) });
const review = (source, links = []) => noteFindings(path, source, { links, titles, parse, today: '2026-01-10' });

test('lists local unresolved destinations and anchors navigation to the link', () => {
  const source = 'See [[Missing|display name]] and [help](https://example.com)';
  const hits = review(source, [
    { target: 'Missing', label: 'display name', from: 4, to: 28 },
    ...['https://example.com', '//example.com', 'Other::Note', '#Section'].map((target) => ({ target, from: 33, to: 59 })),
  ]);
  assert.equal(hits.length, 1);
  const [finding] = hits;
  assert.equal(finding.kind, 'broken');
  assert.equal(finding.label, 'display name → Missing');
  assert.equal(source.slice(finding.from, finding.to), '[[Missing|display name]]');
  assert.equal(finding.anchor.slice(finding.anchorOffset, finding.anchorOffset + finding.to - finding.from),
    '[[Missing|display name]]');
  const [shifted] = review('\n' + source, [{ target: 'Missing', from: 5, to: 29 }]);
  assert.equal(finding.id, shifted.id);
});

test('reports valid overdue dates on unchecked task lines only', () => {
  const source = [
    '- [ ] Buy supplies 📅 2026-01-09',
    '- [ ] Email update [due:: 2025-12-25]',
    '- [x] Completed 📅 2026-01-09',
    '- [ ] Due today 📅 2026-01-10',
    '- [ ] Impossible 📅 2025-02-30',
    '- [ ] Literal `📅 2026-01-09`',
    '- [ ] Scheduled ⏳ 2026-01-09',
    '```md',
    '- [ ] Code example 📅 2026-01-09',
    '```',
  ].join('\n');
  assert.deepEqual(review(source).map(({ kind, detail }) => [kind, detail]), [
    ['overdue', '2026-01-09'],
    ['overdue', '2025-12-25'],
  ]);
  assert.equal(localDay(new Date(2026, 0, 10)), '2026-01-10');
});

test('suggests unique exact titles in prose, prioritizing longer titles', () => {
  const source = [
    'Source, Bravoing, already linked, and duplicate. Alpha Plan, Alpha Plan.',
    '`Bravo` and [Bravo](https://example.com).',
    '```md',
    'Bravo',
    '```',
  ].join('\n');
  assert.deepEqual(review(source, [{ target: 'Already Linked', destination: { path: 'Already Linked.md' } }])
    .map(({ kind, detail, from, to }) => [kind, detail, source.slice(from, to)]),
  [['suggested', 'Alpha Plan.md', 'Alpha Plan']]);
});

test('uses normalized snapshots and stops after cancellation', async () => {
  const controller = new AbortController();
  const index = { notes: [{ path: 'Alpha.md', title: 'Alpha' }], documents: [{ path, source: '\ufeffAlpha\r\n' }] };
  const notes = { links: async (file, source) => {
    assert.equal(file, path);
    assert.equal(source, 'Alpha\n');
    return [];
  } };
  const [finding] = await scanIndex(index, notes, parse, controller.signal);
  assert.equal(finding.from, 0);
  controller.abort();
  await assert.rejects(scanIndex(index, notes, parse, controller.signal), { name: 'AbortError' });
});

test('runs only the enabled review checks', async () => {
  const source = 'Alpha\n\n- [ ] Follow up [due:: 2000-01-01]';
  const index = { notes: [{ path: 'Alpha.md', title: 'Alpha' }], documents: [{ path, source }] };
  const signal = new AbortController().signal;
  const noLinks = { links: () => assert.fail('Should not inspect links for overdue tasks') };
  const overdue = await scanIndex(index, noLinks, parse, signal, { broken: false, suggested: false });
  assert.deepEqual(overdue.map(({ kind }) => kind), ['overdue']);

  const links = { links: async () => [
    { target: 'Missing', from: 0, to: 5 },
    { target: 'Alpha', destination: { path: 'Alpha.md' }, from: 0, to: 5 },
  ] };
  const suggested = await scanIndex(index, links, parse, signal, { broken: false, overdue: false });
  assert.deepEqual(suggested, []);
  const broken = await scanIndex(index, links, () => assert.fail('Should not parse prose for broken links'),
    signal, { overdue: false, suggested: false });
  assert.deepEqual(broken.map(({ kind }) => kind), ['broken']);
});
