import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const url = (path) => new URL(path, import.meta.url);
const manifest = JSON.parse(await readFile(url('manifest.json'), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-document-preview-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);
const result = await build({
  entryPoints: [fileURLToPath(url('src/plugin.ts'))],
  loader: { '.css': 'text' },
  bundle: true, write: false, format: 'iife', target: ['chrome105', 'safari16.4'],
  globalName: 'LodeWebviewPlugin', charset: 'utf8', minify: true,
});
const licenses = await Promise.all(['node_modules/rtf.js/LICENSE', 'node_modules/codepage/LICENSE', 'node_modules/@zip.js/zip.js/LICENSE']
  .map((path) => readFile(url(path), 'utf8')));
const webview = `/*\n${licenses.join('\n\n')}\n*/\n${result.outputFiles[0].text}`;
const bundle = JSON.stringify({ format: 1, manifest, code: 'globalThis.LodePlugin = { default: {} };', webview }) + '\n';
const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
await mkdir(url('dist/'), { recursive: true });
await writeFile(url(`dist/${asset}`), bundle);
await writeFile(url('dist/catalog-entry.json'), JSON.stringify({
  id, name, author, description, version, apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2) + '\n');
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)`);
