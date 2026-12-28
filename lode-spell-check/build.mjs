import { createHash } from 'node:crypto';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { buildJapaneseReadings } from './src/japanese-dictionary.mjs';

const root = new URL('.', import.meta.url);
const read = (path, encoding) => readFile(new URL(path, root), encoding);
const manifest = JSON.parse(await read('manifest.json', 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-spell-check-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) {
  throw new Error(`Release tag must be ${tag}.`);
}

const dictionaries = [
  ['English (US)', 'en-US', 'dictionary-en'],
  ['English (UK)', 'en-GB', 'dictionary-en-gb'],
  ['Español', 'es', 'dictionary-es'],
  ['Français', 'fr', 'dictionary-fr'],
];
const [{ default: fallback, options }] = manifest.settings;
if (JSON.stringify(options) !== JSON.stringify([fallback, ...dictionaries.map(([label]) => label)])) {
  throw new Error('Spell-check options must match the packaged dictionaries.');
}

const compress = (value) => gzipSync(value, { level: 9 }).toString('base64');
const data = await Promise.all(dictionaries.map(async ([label, locale, directory]) => {
  const files = await Promise.all(['aff', 'dic'].map((type) => read(`node_modules/${directory}/index.${type}`, 'utf8')));
  return [label, { locale, archive: compress(JSON.stringify(files)) }];
}));
const engine = 'node_modules/hunspell-wasm/';
const wasm = compress(await read(`${engine}wasm/hunspell.wasm`));
const japanese = compress(JSON.stringify(await buildJapaneseReadings(read)));
const notices = await Promise.all([
  ...dictionaries.map(([, , directory]) => `${directory}/license`),
  'hunspell-wasm/COPYING.MPL',
  'pinyin-pro/LICENSE',
  'opencc-js/LICENSE',
  'opencc-js/THIRD_PARTY_LICENSES.md',
  'opencc-js/LICENSES/Apache-2.0.txt',
  '@langle/ja/README.md',
  '@langle/ja/LICENSE',
].map(async (path) => `${path}\n${await read(`node_modules/${path}`, 'utf8')}`));

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['src/webview.js'],
  bundle: true,
  format: 'iife',
  globalName: 'LodeWebviewPlugin',
  platform: 'browser',
  target: 'es2022',
  external: ['fs/promises', 'module'],
  define: {
    DICTIONARIES: JSON.stringify(Object.fromEntries(data)),
    HUNSPELL_WASM: JSON.stringify(wasm),
    JAPANESE_READINGS: JSON.stringify(japanese),
    'import.meta.url': '""',
    process: 'undefined',
  },
  legalComments: 'inline',
  minify: true,
  write: false,
});
const webview = `/*\nThird-party source and license information: https://github.com/lode-notes/official-plugins/tree/main/lode-spell-check\n\n${notices.join('\n\n').replaceAll('*/', '* /')}\n*/\n${outputFiles[0].text}`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview })}\n`;
const size = checkPluginPackageSize(bundle);

const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('dist/', root);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${size} bytes)\nSHA-256: ${sha256}`);
