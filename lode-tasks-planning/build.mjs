import { createHash } from 'node:crypto';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build } from 'vite';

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
const bundle = JSON.stringify({ format: 1, manifest, code, webview }) + '\n';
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
