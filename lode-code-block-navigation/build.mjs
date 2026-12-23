import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const root = new URL('.', import.meta.url);
const read = (path) => readFile(new URL(path, root));
const manifest = JSON.parse(await read('manifest.json'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-code-block-navigation-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) {
  throw new Error(`Release tag must be ${tag}.`);
}

const runtime = 'node_modules/web-tree-sitter/';
const javascript = 'node_modules/tree-sitter-javascript/';
const typescript = 'node_modules/tree-sitter-typescript/';
const python = 'node_modules/tree-sitter-python/';
const rust = 'node_modules/tree-sitter-rust/';
const compress = async (path) => gzipSync(await read(path), { level: 9 }).toString('base64');
const [runtimeArchive, js, ts, tsx, py, rs] = await Promise.all([
  compress(`${runtime}tree-sitter.wasm`), compress(`${javascript}tree-sitter-javascript.wasm`),
  compress(`${typescript}tree-sitter-typescript.wasm`), compress(`${typescript}tree-sitter-tsx.wasm`),
  compress(`${python}tree-sitter-python.wasm`), compress(`${rust}tree-sitter-rust.wasm`),
]);
const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['src/webview.js'],
  bundle: true,
  format: 'iife',
  globalName: 'LodeWebviewPlugin',
  platform: 'browser',
  target: 'es2022',
  external: ['fs', 'module', 'path', 'url'],
  define: {
    TREE_SITTER_RUNTIME: JSON.stringify(runtimeArchive),
    TREE_SITTER_GRAMMARS: JSON.stringify({ javascript: js, typescript: ts, tsx, python: py, rust: rs }),
    'import.meta.url': '""',
    process: 'undefined',
  },
  minify: true,
  write: false,
});
const notices = (await Promise.all([runtime, javascript, typescript, python, rust].map((path) => read(`${path}LICENSE`))))
  .join('\n\n').replaceAll('*/', '* /');
const webview = `/*!\n${notices}\n*/\n${outputFiles[0].text}`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview })}\n`;
const size = Buffer.byteLength(bundle);
if (size > 2 * 1024 * 1024) throw new Error(`Package exceeds Lode’s 2 MiB limit (${size} bytes).`);

const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', root);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${size} bytes)`);
