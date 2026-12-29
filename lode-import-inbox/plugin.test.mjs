import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultInboxRule, inboxDestination, inboxFormat, matchingRule, outputPath } from './src/model.ts';
import { prepareInboxDraft } from './src/convert.ts';
import { importedInboxNote, inboxReceipt, inboxRecord } from './src/receipt.ts';
import { fingerprintFile } from './src/fingerprint.ts';
import { fullPage, moveCorner, projectPage } from './src/scanner/geometry.ts';
import { contactFile, fileLink, readCard } from './src/scanner/contact.ts';
import { parse } from 'yaml';

test('rectifies a perspective crop and rejects a corner that would cross an edge', () => {
  const original = fullPage();
  const corners = moveCorner(original, 0, { x: .18, y: .25 });
  assert.equal(moveCorner(corners, 0, { x: .9, y: .9 }), corners);
  const project = projectPage(corners);
  for (const [i, { x, y }] of original.entries()) {
    const source = project(x, y);
    assert.ok(Math.abs(source.x - corners[i].x) < 1e-9);
    assert.ok(Math.abs(source.y - corners[i].y) < 1e-9);
  }
  const center = project(.5, .5);
  // A projective map sends the center to the intersection of the crop's diagonals.
  assert.ok(Math.abs(center.x + center.y - 1) < 1e-9);
});

test('suggests contact properties and writes editable YAML with a relative scan link', async () => {
  const fields = readCard('Ada Example\nStudio North\nEngineering Manager\nada@example.org\n+1 (555) 010-1234\nhttps://example.org');
  assert.deepEqual(fields, {
    name: 'Ada Example', company: 'Studio North', role: 'Engineering Manager', email: 'ada@example.org',
    phone: '+1 (555) 010-1234', website: 'https://example.org', address: '',
  });
  const file = contactFile({ ...fields, name: 'Ada: Example', address: '1 Main St #200' }, 'People/Business card (2).jpg');
  assert.equal(file.name, 'Contact - Ada Example.md');
  const [, yaml, body] = (await file.text()).split('---\n');
  assert.deepEqual(parse(yaml), { type: 'contact', ...fields, name: 'Ada: Example', address: '1 Main St #200' });
  assert.match(body, /!\[Business card\]\(Business%20card%20%282%29\.jpg\)/u);
  assert.equal(fileLink('People/A #1.md', 'Contact note'), '[Contact note](A%20%231.md)');
});

const conversion = { table: (text) => {
  assert.match(text, /Name[,\t]Cost\r?\n/);
  return '| Name | Cost |\n| --- | --- |\n| Pen \\| pencil | 2 |';
} };
const signal = new AbortController().signal;
const fixture = (path, bytes) => ({ path, size: bytes.length, stamp: String(bytes.length), modified: Date.UTC(2026, 11, 9) });
const fingerprint = 'f'.repeat(64);

test('prepares a watched text file and saves a portable Markdown draft with its source receipt', async () => {
  const source = 'Cafe\u0301\u00a0menu\r\nSecond line\rLast line\n';
  const bytes = new TextEncoder().encode(source);
  const draft = await prepareInboxDraft(fixture('Inbox/Letter.txt', bytes), 'text', bytes, defaultInboxRule, conversion, signal, () => {});
  assert.equal(draft.markdown, 'Café menu\nSecond line\nLast line\n');
  assert.equal(draft.title, 'Letter');
  const path = outputPath(draft.title, draft.destination, 'Inbox');
  const note = importedInboxNote(draft, path, 'Inbox/Letter.txt', 'text', fingerprint);
  assert.equal(path, 'Imported/Letter.md');
  assert.equal(inboxReceipt(note), fingerprint);
  assert.match(note, /import_source_file: Letter\.txt/);
  assert.match(note, /\[Letter\.txt\]\(\.\.\/Inbox\/Letter\.txt\)/);
});

test('applies the first saved rule by format and prefix and prevents output feeding back into the watch', () => {
  const onlyBills = { ...defaultInboxRule, id: 'bills', name: 'Bills', match: 'pdf', prefix: 'invoice-', destination: 'Bills' };
  assert.equal(matchingRule('Inbox/INVOICE-1.PDF', 'pdf', [onlyBills, defaultInboxRule]), onlyBills);
  assert.equal(matchingRule('Inbox/invoice-1.md', 'markdown', [onlyBills, defaultInboxRule]), defaultInboxRule);
  assert.equal(inboxFormat('Inbox/chart.TSV'), 'table');
  assert.equal(inboxDestination('Incoming', 'Incoming/PDF'), 'Incoming');
  for (const destination of ['inbox', 'Inbox/Converted', '../away', 'Lode Trash/Items', 'C:/Outside']) {
    assert.throws(() => inboxDestination(destination, 'Inbox'), Error, destination);
  }
});

test('passes CSV and TSV to Lode’s table converter', async () => {
  for (const [extension, separator] of [['csv', ','], ['tsv', '\t']]) {
    const bytes = new TextEncoder().encode('Name' + separator + 'Cost\r\n"Pen | pencil"' + separator + '2\n');
    const draft = await prepareInboxDraft(fixture('Inbox/Budget.' + extension, bytes), 'table', bytes, defaultInboxRule, conversion, signal, () => {});
    assert.equal(draft.markdown, '| Name | Cost |\n| --- | --- |\n| Pen \\| pencil | 2 |');
  }
});

test('preserves Markdown frontmatter and literal text, even with extracted metadata disabled', async () => {
  const bytes = new TextEncoder().encode('---\r\nstatus: draft # keep\r\n---\r\n\r\n    Cafe\u0301\u00a0menu\r\n');
  const rule = { ...defaultInboxRule, includeMetadata: false, linkOriginal: false };
  const file = 'Inbox/Original.md';
  const draft = await prepareInboxDraft(fixture(file, bytes), 'markdown', bytes, rule, conversion, signal, () => {});
  const note = importedInboxNote(draft, 'Original.md', file, 'markdown', fingerprint);
  assert.equal(inboxReceipt(note), fingerprint);
  assert.match(note, /status: draft # keep/u);
  assert.match(note, /\n    Cafe\u0301\u00a0menu\n$/u);
  assert.doesNotMatch(note, /import_source_file/u);
  assert.throws(() => importedInboxNote({ ...draft, markdown: '---\nstatus: [draft,\n---\nText' }, 'Original.md', file, 'markdown', fingerprint), /Fix the draft/u);
});

test('uses the original Markdown record ID even if the draft metadata is edited', async () => {
  const source = '---\r\nimport_record: "crm:ticket-42"\r\n---\r\n# First delivery';
  const key = inboxRecord(source);
  assert.equal(key, 'crm:ticket-42');
  assert.equal(inboxReceipt(source), undefined);
  assert.equal(inboxRecord('# Example\nimport_record: "crm:ticket-42"'), undefined);
  for (const invalid of ['42', 'null', '"no-source"', '"crm:ticKet"', '["crm", "ticket-42"]']) {
    assert.throws(() => inboxRecord(`---\nimport_record: ${invalid}\n---\n`), /quoted source:id/u);
  }

  const bytes = new TextEncoder().encode(source);
  const draft = await prepareInboxDraft(fixture('Inbox/First.md', bytes), 'markdown', bytes,
    { ...defaultInboxRule, includeMetadata: false }, conversion, signal, () => {});
  draft.markdown = '---\nimport_record: "crm:other"\n---\n# Reviewed delivery';
  const note = importedInboxNote(draft, 'Imported/First.md', 'Inbox/First.md', 'markdown', key);
  assert.equal(inboxReceipt(note), key);
  assert.match(note, /Reviewed delivery/u);
  assert.doesNotMatch(note, /crm:other|lode_import_fingerprint/u);
});

test('fingerprints match across split reads but detect changed file contents', async () => {
  const bytes = new Uint8Array(600_007).fill(42);
  async function hash(partSize) {
    let position = 0;
    return fingerprintFile(bytes.length, async (into) => {
      const chunk = bytes.subarray(position, position + Math.min(into.length, partSize));
      into.set(chunk);
      position += chunk.length;
      return chunk.length;
    }, signal);
  }
  const first = await hash(8000);
  assert.equal(first, await hash(333_333));
  bytes[510_000] = 43;
  assert.notEqual(first, await hash(8000));
  await assert.rejects(fingerprintFile(10, async () => null, signal), /ended/);
});
