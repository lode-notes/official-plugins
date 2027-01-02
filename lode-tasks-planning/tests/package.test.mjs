import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

test('builds a trusted v15 package with matching release metadata and checksum', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'lode-tasks-planning-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  const tag = `lode-tasks-planning-v${manifest.version}`;
  const build = (ref) => execFileSync(process.execPath, [fileURLToPath(new URL('../build.mjs', import.meta.url))], {
    env: { ...process.env, LODE_PLUGIN_DIST: folder, GITHUB_REF_TYPE: ref === tag ? 'branch' : 'tag', GITHUB_REF_NAME: ref, GITHUB_REPOSITORY: 'lode-notes/official-plugins' },
    stdio: 'pipe',
  });
  assert.throws(() => build('lode-tasks-planning-v0.0.0'), new RegExp(`Release tag must be ${tag}\\.`));
  build(tag);

  const entry = JSON.parse(await readFile(join(folder, 'catalog-entry.json'), 'utf8'));
  const bytes = await readFile(join(folder, entry.asset));
  const bundle = JSON.parse(bytes);
  assert.equal(bundle.format, 1);
  assert.deepEqual(bundle.manifest, manifest);
  assert.ok(manifest.permissions.includes('vault:modify'));
  assert.deepEqual(manifest.platforms, ['desktop', 'mobile']);
  assert.equal(manifest.apiVersion, 15);
  assert.equal(entry.id, manifest.id);
  assert.equal(entry.tag, tag);
  assert.equal(entry.asset, `${manifest.id}-${manifest.version}.lode-plugin`);
  assert.equal(entry.sha256, createHash('sha256').update(bytes).digest('hex'));
  // Svelte initializes browser DOM operations at module load; browser.test.mjs exercises activation.
  assert.match(bundle.webview, /var LodeWebviewPlugin = \{ activate\(api\)/);
  assert.equal(runInNewContext(`${bundle.code}\ntypeof LodePlugin.default`), 'object');
});
