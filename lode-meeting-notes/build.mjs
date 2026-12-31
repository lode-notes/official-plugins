import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

const directory = process.argv[2];
if (!directory) throw new Error('Pass the directory containing the platform helpers.');
const supported = ['windows-x86_64.exe', 'linux-x86_64', 'linux-aarch64', 'macos-x86_64', 'macos-aarch64'];
const targets = process.argv[3] === '--local'
  ? [`${{ win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform]}-${{ x64: 'x86_64', arm64: 'aarch64' }[process.arch]}${process.platform === 'win32' ? '.exe' : ''}`]
  : supported;
if (process.argv[3] === '--local' && process.env.GITHUB_REF_TYPE === 'tag') throw new Error('Release builds require every platform helper.');
const helpers = {};
for (const target of targets) {
  const filename = 'lode-meeting-notes-' + target;
  const bytes = await readFile(join(directory, filename));
  if (!bytes.length || bytes.length > 4 * 1024 * 1024) throw new Error('Invalid helper size for ' + filename);
  helpers[filename] = brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY },
  }).toString('base64');
}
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
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview, calendarEngine: { helpers, licenses: notice } })}\n`;
checkPluginPackageSize(bundle);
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
