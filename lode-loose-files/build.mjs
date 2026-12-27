import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const license = (await readFile(new URL('./LICENSE', import.meta.url), 'utf8')).replace(/\r\n/gu, '\n').trim();
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-loose-files-v${version}`;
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
  target: ['chrome105', 'safari16.4'],
  minify: true,
  write: false,
});

const code = 'globalThis.LodePlugin = { default: {} };';
const webview = `/*\n${license}\n*/\n${outputFiles[0].text}`;
const content = `${JSON.stringify({ format: 1, manifest, code, webview })}\n`;
const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(content).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), content);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(content)} bytes)\nSHA-256: ${sha256}`);
