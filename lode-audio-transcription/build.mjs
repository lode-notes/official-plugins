import { createHash } from 'node:crypto';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const dir = fileURLToPath(new URL('.', import.meta.url));
const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-audio-transcription-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const dependency = new URL('./node_modules/@fugood/node-whisper-wasm/', import.meta.url);
const engine = JSON.parse(await readFile(new URL('package.json', dependency), 'utf8'));
const binary = await readFile(new URL('wasm/whisper-node.wasm', dependency));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const options = { absWorkingDir: dir, bundle: true, write: false, minify: true, target: 'chrome105', format: 'iife',
  legalComments: 'inline' };
const worker = await build({
  ...options,
  entryPoints: ['src/worker.ts'],
  alias: { 'whisper-factory': fileURLToPath(new URL('wasm/whisper-node.js', dependency)) },
  // The generated Emscripten loader has a Node-only branch; this worker runs in a WebView.
  external: ['node:*'],
  define: { 'import.meta.url': 'self.location.href' },
});
const plugin = await build({
  ...options,
  entryPoints: ['src/plugin.ts'],
  globalName: 'LodeWebviewPlugin',
  define: {
    WHISPER_WORKER: JSON.stringify(worker.outputFiles[0].text),
    WHISPER_ENGINE: JSON.stringify({
      url: `https://cdn.jsdelivr.net/npm/${engine.name}@${engine.version}/wasm/whisper-node.wasm`,
      size: binary.byteLength,
      sha256: digest(binary),
    }),
  },
});
const notices = await readFile(new URL('./THIRD-PARTY-NOTICES.txt', import.meta.url), 'utf8');

const bundle = JSON.stringify({
  format: 1, manifest, code: 'globalThis.LodePlugin = { default: {} };', webview: `/*\n${notices}*/\n${plugin.outputFiles[0].text}`,
}) + '\n';
checkPluginPackageSize(bundle);
const asset = `${id}-${version}.lode-plugin`;
const sha256 = digest(bundle);
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), JSON.stringify({
  id, name, author, description, version, apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2) + '\n');
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
