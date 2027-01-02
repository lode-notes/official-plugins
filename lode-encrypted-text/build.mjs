import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import manifest from './manifest.json' with { type: 'json' };

const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-encrypted-text-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag)
  throw Error(`Expected ${tag}`);
const result = await build({
  entryPoints: ['src/webview.js'], bundle: true, format: 'iife', globalName: 'LodeWebviewPlugin',
  target: ['chrome105', 'safari16.4'], minify: true, write: false,
});
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = JSON.stringify({format: 1, manifest, code, webview: result.outputFiles[0].text}) + '\n';
checkPluginPackageSize(bundle);
const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
await mkdir('dist', {recursive:true});
await writeFile(`dist/${asset}`, bundle);
await writeFile('dist/catalog-entry.json', JSON.stringify({
  id, name, author, description, version, apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2) + '\n');
