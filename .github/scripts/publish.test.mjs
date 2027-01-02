import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { releaseListing, seedOfficialCatalog, withListing } from './publish.mjs';

const repo = 'lode-notes/official-plugins';
const first = { id: 'lode-tools.first', version: '0.2.9', repository: repo, sha256: 'a'.repeat(64) };
const second = { id: 'lode-tools.second', version: '0.1.0', repository: repo, sha256: 'b'.repeat(64) };

test('new releases can seed the Lode 1.6 catalog without replacing legacy packages', () => {
  const description = 'Example. Newer releases require Lode 1.6.0 or later.';
  const legacy = { format: 1, plugins: [{ ...first, description }], blocked: [second.sha256] };
  const seeded = seedOfficialCatalog(legacy);
  assert.deepEqual(seeded, { ...legacy, plugins: [{ ...first, description: 'Example.' }] });
  const next = { ...first, version: '0.3.0', description: 'New package.', sha256: 'd'.repeat(64) };
  assert.deepEqual(withListing(seeded, next), { ...seeded, plugins: [next] });
  assert.deepEqual(legacy.plugins, [{ ...first, description }]);
});

test('catalog publication preserves other releases and blocks without downgrading', () => {
  const catalog = { format: 1, plugins: [first, second], blocked: ['c'.repeat(64)] };
  const next = { ...first, version: '0.2.10', sha256: 'd'.repeat(64) };
  assert.equal(withListing(catalog, { ...next, sha256: catalog.blocked[0] }), null);
  const published = withListing(catalog, next);
  assert.deepEqual(published.plugins, [next, second]);
  assert.deepEqual(published.blocked, catalog.blocked);
  assert.deepEqual(catalog.plugins, [first, second]);
  assert.equal(withListing(published, first), null);
  assert.equal(withListing(published, next), null);
  assert.throws(() => withListing(catalog, { ...next, repository: 'somebody/else' }), /Publisher changed/);
});

test('catalog metadata must pin the exact packaged bytes and manifest', (t) => {
  const folder = 'lode-first';
  const directory = mkdtempSync(join(tmpdir(), 'lode-release-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const manifest = { id: first.id, version: first.version, name: 'First', author: 'Lode', description: 'Example', apiVersion: 15 };
  const bundle = JSON.stringify({ format: 1, manifest, code: 'example' });
  const asset = `${first.id}-${first.version}.lode-plugin`;
  const entry = {
    ...manifest, repository: repo, tag: `${folder}-v${first.version}`, asset,
    sha256: createHash('sha256').update(bundle).digest('hex'),
  };
  const listing = join(directory, 'catalog-entry.json');
  writeFileSync(listing, JSON.stringify(entry));
  writeFileSync(join(directory, asset), bundle);
  assert.deepEqual(releaseListing(directory, folder, repo, manifest), entry);
  assert.throws(() => releaseListing(directory, 'lode-other', repo, manifest), /Invalid catalog-entry/);
  writeFileSync(join(directory, asset), 'changed');
  assert.throws(() => releaseListing(directory, folder, repo, manifest), /checksum/);
});

test('only the combined reader retires standalone auto-scroll', () => {
  const scroll = { ...first, id: 'lode-tools.auto-scroll-reading', sha256: 'd'.repeat(64) };
  const reader = { ...first, id: 'lode-tools.ebook-reader', version: '0.1.0' };
  const catalog = { format: 1, plugins: [scroll], blocked: [] };
  assert.ok(withListing(catalog, reader).plugins.some(p => p.id === scroll.id));
  const merged = { ...reader, version: '0.2.0' };
  assert.deepEqual(withListing(catalog, merged).plugins, [merged]);
});

test('publishing the merged planner retires the standalone Kanban listing without blocking installs', () => {
  const kanban = { ...first, id: 'lode-tools.kanban', version: '0.1.0' };
  const planner = { ...second, id: 'lode-tools.tasks-planning', version: '0.4.0' };
  const merged = { ...planner, version: '0.5.0', sha256: 'd'.repeat(64) };
  const catalog = { format: 1, plugins: [kanban, planner], blocked: [] };
  assert.deepEqual(withListing(catalog, { ...merged, version: '0.4.1' }).plugins.map(({ id }) => id), [kanban.id, planner.id]);
  const updated = withListing(catalog, merged);
  assert.deepEqual(updated.plugins, [merged]);
  assert.deepEqual(updated.blocked, []);
  assert.equal(withListing(updated, merged), null);
});

test('publishing Lode Writing Tools replaces Spell Check and retires Writing Completions', () => {
  const spellCheck = { ...first, id: 'lode-tools.spell-check', version: '0.1.0' };
  const completions = { ...second, id: 'lode-tools.completions' };
  const merged = { ...spellCheck, name: 'Lode Writing Tools', version: '0.2.0', sha256: 'd'.repeat(64) };
  const catalog = { format: 1, plugins: [spellCheck, completions], blocked: [] };
  assert.equal(withListing(catalog, { ...merged, version: '0.1.1' }).plugins[1], completions);
  assert.deepEqual(withListing(catalog, merged), { ...catalog, plugins: [merged] });
});

test('only retire highlight sync once Import & Capture includes it', () => {
  const catalog = { format: 1, blocked: [] };
  const merged = { ...first, id: 'lode-tools.import-inbox', version: '0.3.0' };
  const highlights = { ...second, id: 'lode-tools.reading-highlight-sync' };
  const previous = { ...catalog, plugins: [merged, highlights] };
  const scanner = { ...merged, version: '0.4.0' };
  const combined = { ...merged, version: '0.5.0' };
  assert.deepEqual(withListing(previous, scanner).plugins, [scanner, highlights]);
  assert.deepEqual(withListing(previous, combined).plugins, [combined]);
});

test('publishing Import & Capture updates Import Inbox and retires both standalone listings', () => {
  const inbox = { ...first, id: 'lode-tools.import-inbox', version: '0.1.0' };
  const importer = { ...second, id: 'lode-tools.importer' };
  const looseFiles = { ...second, id: 'lode-tools.loose-files', sha256: 'c'.repeat(64) };
  const merged = { ...inbox, name: 'Import & Capture', version: '0.3.0', sha256: 'd'.repeat(64) };
  const catalog = { format: 1, plugins: [inbox, importer, looseFiles], blocked: [] };
  const olderInbox = { ...merged, version: '0.2.0' };
  assert.deepEqual(withListing(catalog, olderInbox).plugins, [olderInbox, importer, looseFiles]);
  assert.deepEqual(withListing(catalog, merged), { ...catalog, plugins: [merged] });
});
