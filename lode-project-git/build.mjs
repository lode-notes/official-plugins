import { createHash } from 'node:crypto';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build } from 'vite';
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
  const filename = 'lode-project-git-' + target;
  const bytes = await readFile(join(directory, filename));
  if (!bytes.length || bytes.length > 4 * 1024 * 1024) throw new Error('Invalid helper size for ' + filename);
  helpers[filename] = brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY },
  }).toString('base64');
}
const license = await readFile(new URL('./LICENSE', import.meta.url), 'utf8');
const diffLicense = await readFile(new URL('./node_modules/diff/LICENSE', import.meta.url), 'utf8');
const licenses = `${license}\n\nDiff dependency:\n\n${diffLicense}`;

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-project-git-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const results = await build({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: false,
  plugins: [svelte()],
  build: {
    write: false, minify: true, target: ['chrome105', 'safari16.4'],
    lib: { entry: 'src/plugin.ts', name: 'OfficialPlugin', formats: ['iife'] },
  },
});
const output = (Array.isArray(results) ? results : [results]).flatMap(({ output }) => output);
const script = output.find(({ type }) => type === 'chunk');
const style = output.find(({ fileName }) => fileName.endsWith('.css'));
if (!script || !style) throw new Error('The plugin build must contain JavaScript and CSS.');
const css = String(style.source);
const webview = script.code + `\nvar LodeWebviewPlugin = { activate(api) {
  const result = OfficialPlugin.activate(api);
  api.addStyle(${JSON.stringify(css)});
  return result;
} };\n`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = JSON.stringify({ format: 1, manifest, code, webview, projectGitEngine: { helpers, licenses } }) + '\n';
checkPluginPackageSize(bundle);

const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2) + '\n');
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
