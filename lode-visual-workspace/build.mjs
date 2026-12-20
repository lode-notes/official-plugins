import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build } from 'vite';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-visual-workspace-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const results = await build({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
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
const flowDependencies = ['@xyflow/svelte', '@xyflow/system', '@svelte-put/shortcut', 'd3-color', 'd3-dispatch', 'd3-drag',
  'd3-ease', 'd3-interpolate', 'd3-selection', 'd3-timer', 'd3-transition', 'd3-zoom'];
const notices = await Promise.all(flowDependencies.map(async (name) => {
  const license = await readFile(new URL(`./node_modules/${name}/LICENSE`, import.meta.url), 'utf8');
  return `${name}\n${license.trim()}`;
}));
const webview = `/*!\n${notices.join('\n\n')}\n*/\n` +
  script.code + `\nvar LodeWebviewPlugin = { activate(api) {
  const result = OfficialPlugin.activate(api);
  api.addStyle(${JSON.stringify(css)});
  return result;
} };\n`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = JSON.stringify({ format: 1, manifest, code, webview }) + '\n';
if (Buffer.byteLength(bundle) > 2 * 1024 * 1024) throw new Error('Keep the plugin package under 2 MiB.');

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
