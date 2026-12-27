import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('.', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-loose-files-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Expected ${tag}.`);
const { outputFiles: [output] } = await build({
  absWorkingDir: fileURLToPath(root), entryPoints: ['webview.js'], bundle: true, platform: 'browser',
  format: 'iife', globalName: 'LodeWebviewPlugin', target: 'es2022', write: false,
});
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview: output.text })}\n`;
const bytes = Buffer.byteLength(bundle);
if (bytes > 2 * 1024 * 1024) throw new Error(`Package exceeds Lode's 2 MiB limit (${bytes} bytes).`);
const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('dist/', root);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${bytes} bytes)`);
