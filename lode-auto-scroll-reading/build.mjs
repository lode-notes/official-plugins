import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('.', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-auto-scroll-reading-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) {
  throw new Error(`Release tag must be ${tag}.`);
}

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['src/webview.js'],
  bundle: true,
  format: 'iife',
  globalName: 'LodeWebviewPlugin',
  platform: 'browser',
  target: ['chrome105', 'safari16.4'],
  loader: { '.css': 'text' },
  minify: true,
  write: false,
});
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview: outputFiles[0].text })}\n`;
if (Buffer.byteLength(bundle) > 2 * 1024 * 1024) throw new Error('Keep the plugin package under 2 MiB.');

const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('dist/', root);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
