import { createHash } from 'node:crypto';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build } from 'vite';
import { join, resolve } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

async function calendarHelpers(directory) {
  if (!directory) {
    if (process.env.GITHUB_REF_TYPE === 'tag') throw new Error('Release builds require calendar helpers.');
    return undefined;
  }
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
  return helpers;
}

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-tasks-planning-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const results = await build({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: false,
  plugins: [svelte()],
  build: {
    write: false, minify: true, target: ['chrome105', 'safari16.4'],
    lib: { entry: 'src/plugin.ts', name: 'TasksPlanning', formats: ['iife'] },
  },
});
const output = (Array.isArray(results) ? results : [results]).flatMap(({ output }) => output);
const script = output.find(({ type }) => type === 'chunk');
const style = output.find(({ fileName }) => fileName.endsWith('.css'));
if (!script || !style) throw new Error('The planner build must contain JavaScript and CSS.');
const css = String(style.source) + '\n' +
  'dialog[data-dialog="trusted-modal"]:has(.task-planner, .markdown-board) { width: min(1100px, calc(100vw - 28px)); }';
const webview = script.code + `\nvar LodeWebviewPlugin = { activate(api) {
  const result = TasksPlanning.activate(api);
  api.addStyle(${JSON.stringify(css)});
  return result;
} };\n`;
const [{ output: [commands] }] = await build({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: false,
  build: {
    write: false, minify: true, target: ['es2022'],
    lib: { entry: 'src/commands.js', name: 'TasksPlanningCommands', formats: ['iife'] },
  },
});
const code = commands.code + '\nglobalThis.LodePlugin = { default: TasksPlanningCommands };';
const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const notice = `${await read('LICENSE')}\nical.js source: https://registry.npmjs.org/ical.js/-/ical.js-2.2.1.tgz\n${await read('node_modules/ical.js/LICENSE')}`;
const helpers = await calendarHelpers(process.argv[2]);
const calendarEngine = helpers && { helpers, licenses: notice };
const bundle = JSON.stringify({ format: 1, manifest, code, calendarEngine,
  webview: `/*\n${notice.replaceAll('*/', '* /')}\n*/\n${webview}` }) + '\n';
checkPluginPackageSize(bundle);

const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = resolve(process.env.LODE_PLUGIN_DIST || fileURLToPath(new URL('./dist/', import.meta.url)));
await mkdir(dist, { recursive: true });
await writeFile(join(dist, asset), bundle);
await writeFile(join(dist, 'catalog-entry.json'), JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2) + '\n');
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
