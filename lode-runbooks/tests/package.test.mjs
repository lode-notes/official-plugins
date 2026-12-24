import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('builds a trusted v15 package with matching release metadata and checksum', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'lode-runbooks-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const file of ['build.mjs', 'manifest.json', 'webview.js']) {
    await copyFile(new URL(`../${file}`, import.meta.url), join(folder, file));
  }
  const manifest = JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8'));
  const tag = `lode-runbooks-v${manifest.version}`;
  const build = (ref) => execFileSync(process.execPath, [join(folder, 'build.mjs')], {
    env: { ...process.env, GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: ref, GITHUB_REPOSITORY: 'lode-notes/official-plugins' },
    stdio: 'pipe',
  });
  assert.throws(() => build('lode-runbooks-v0.0.0'), new RegExp(`Release tag must be ${tag}\\.`));
  build(tag);

  const dist = join(folder, 'dist');
  const entry = JSON.parse(await readFile(join(dist, 'catalog-entry.json'), 'utf8'));
  const bytes = await readFile(join(dist, entry.asset));
  const bundle = JSON.parse(bytes);
  assert.equal(bundle.format, 1);
  assert.deepEqual(bundle.manifest, manifest);
  assert.deepEqual(manifest.permissions, ['app:trusted']);
  assert.deepEqual(manifest.platforms, ['desktop']);
  assert.equal(manifest.apiVersion, 15);
  assert.equal(entry.id, manifest.id);
  assert.equal(entry.tag, tag);
  assert.equal(entry.asset, `${manifest.id}-${manifest.version}.lode-plugin`);
  assert.equal(entry.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(runInNewContext(`${bundle.webview}\ntypeof LodeWebviewPlugin.activate`), 'function');
  assert.equal(runInNewContext(`${bundle.code}\ntypeof LodePlugin.default`), 'object');
});
