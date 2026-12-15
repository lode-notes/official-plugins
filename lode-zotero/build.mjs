import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-zotero-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) {
  throw new Error(`Release tag must be ${tag}.`);
}

async function bundleEntry(entry, globalName, platform) {
  const { outputFiles } = await build({
    absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
    entryPoints: [entry], bundle: true, format: 'iife', globalName, platform,
    target: 'es2022', write: false, legalComments: 'inline',
  });
  return outputFiles[0].text;
}

const [code, webview] = await Promise.all([
  bundleEntry('src/index.js', 'LodePlugin', 'neutral'),
  bundleEntry('src/webview.js', 'LodeWebviewPlugin', 'browser'),
]);
const asset = `${id}-${version}.lode-plugin`;
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview })}\n`;
if (Buffer.byteLength(bundle) > 2 * 1024 * 1024) throw new Error('Keep the plugin package under 2 MiB.');
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
