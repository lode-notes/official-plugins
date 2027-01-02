import { createHash } from 'node:crypto';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build } from 'vite';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-ai-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const root = fileURLToPath(new URL('.', import.meta.url));
const cli = await build({
  root,
  configFile: false,
  build: {
    write: false, minify: true, target: 'node22',
    lib: { entry: 'cli.mjs', formats: ['es'] },
    rollupOptions: { external: [/^node:/] },
  },
});
const markedLicense = await readFile(new URL('./node_modules/marked/LICENSE', import.meta.url), 'utf8');
const cliScript = `/*! Bundled Markdown renderer: Marked\n${markedLicense.trim()}\n*/\n` +
  cli[0].output.find(({ type }) => type === 'chunk').code;
const results = await build({
  root,
  configFile: false,
  define: { LODE_CLI_SCRIPT: JSON.stringify(cliScript) },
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
const webview = script.code + `\nvar LodeWebviewPlugin = {
  activate() {},
  mountChat(root, view) { return OfficialPlugin.mountChat(root, view, ${JSON.stringify(css)}); },
  mountSettings(root, host) { return OfficialPlugin.mountSettings(root, host, ${JSON.stringify(css)}); },
  mountMcp(root, view) { return OfficialPlugin.mountMcp(root, view, ${JSON.stringify(css)}); },
  mountSearchAnswer(root, view) { return OfficialPlugin.mountSearchAnswer(root, view, ${JSON.stringify(css)}); },
};\n`;
const code = await readFile(new URL('./plugin.js', import.meta.url), 'utf8');
const bundle = JSON.stringify({ format: 1, manifest, code, webview }) + '\n';
checkPluginPackageSize(bundle);

const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('lode-cli.mjs', dist), cliScript);
await writeFile(new URL('catalog-entry.json', dist), JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2) + '\n');
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
