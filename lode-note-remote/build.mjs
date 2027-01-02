import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { checkPluginPackageSize } from '../shared/package-size.mjs';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const manifest = JSON.parse(await read('./manifest.json'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-note-remote-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);
const locales = Object.fromEntries(await Promise.all((await readdir(new URL('./src/locales/', import.meta.url)))
  .filter(file => file.endsWith('.json')).map(async file => [file.slice(0, -5), JSON.parse(await read('./src/locales/' + file))])));
const webview = `var LodeWebviewPlugin = (() => {
const locales = ${JSON.stringify(locales)};
${await read('./src/remote.js')}
${await read('./src/webview.js')}
return { activate };
})();`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = JSON.stringify({ format: 1, manifest, code, webview }) + '\n';
checkPluginPackageSize(bundle);
const asset = `${id}-${version}.lode-plugin`;
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256: createHash('sha256').update(bundle).digest('hex'),
}, null, 2) + '\n');
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)`);
