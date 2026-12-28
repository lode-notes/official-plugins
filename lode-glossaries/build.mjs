import { createHash } from 'node:crypto';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-glossaries-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) {
  throw new Error(`Release tag must be ${tag}.`);
}

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  entryPoints: ['src/webview.js'],
  bundle: true,
  format: 'iife',
  globalName: 'LodeWebviewPlugin',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  write: false,
});
const markedLicense = await readFile(new URL('./node_modules/marked/LICENSE.md', import.meta.url), 'utf8');
const yamlLicense = await readFile(new URL('./node_modules/yaml/LICENSE', import.meta.url), 'utf8');
const webview = `/*\n${markedLicense}\n\n${yamlLicense}\n*/\n${outputFiles[0].text}`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview })}\n`;
checkPluginPackageSize(bundle);
const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
