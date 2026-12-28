import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const yamlLicense = await readFile(new URL('./node_modules/yaml/LICENSE', import.meta.url), 'utf8');
const { outputFiles: [script] } = await build({
  entryPoints: [fileURLToPath(new URL('./webview.js', import.meta.url))],
  bundle: true, format: 'iife', globalName: 'LodeWebviewPlugin', minify: true, write: false,
  banner: { js: `/* yaml license:\n${yamlLicense}*/` },
});
const webview = script.text;
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-runbooks-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const asset = `${id}-${version}.lode-plugin`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview })}\n`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = process.env.LODE_PLUGIN_DIST ?? fileURLToPath(new URL('./dist/', import.meta.url));
await mkdir(dist, { recursive: true });
await writeFile(join(dist, asset), bundle);
await writeFile(join(dist, 'catalog-entry.json'), `${JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
