import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('.', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const manifest = JSON.parse(await read('manifest.json'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-meeting-notes-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) {
  throw new Error(`Release tag must be ${tag}.`);
}

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['src/webview.js'],
  bundle: true, minify: true, format: 'iife', globalName: 'LodeWebviewPlugin',
  platform: 'browser', target: 'es2022', write: false,
});
const notice = `${await read('LICENSE')}\nical.js source: https://registry.npmjs.org/ical.js/-/ical.js-2.2.1.tgz\n${await read('node_modules/ical.js/LICENSE')}`;
const webview = `/*\n${notice.replaceAll('*/', '* /')}\n*/\n${outputFiles[0].text}`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview })}\n`;
const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', root);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)`);
