import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const read = (path) => readFile(new URL(path, import.meta.url));
const manifest = JSON.parse(await read('./manifest.json'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-ironcalc-spreadsheets-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const ironcalc = './node_modules/@ironcalc/wasm-xlsx/';
const wasm = gzipSync(await read(`${ironcalc}wasm_bg.wasm`), { level: 9 }).toString('base64');
const css = await read('./src/spreadsheet.css');
const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  entryPoints: ['src/plugin.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'IronCalcSpreadsheets',
  target: ['chrome105', 'safari16.4'],
  minify: true,
  legalComments: 'none',
  define: { LODE_IRONCALC_WASM: JSON.stringify(wasm), LODE_SPREADSHEET_CSS: JSON.stringify(css.toString()) },
});

const notices = (await Promise.all([
  read('./LICENSE'), read(`${ironcalc}LICENSE-MIT`), read(`${ironcalc}LICENSE-Apache-2.0`),
  read(`${ironcalc}THIRD-PARTY-NOTICES.md`), read('./node_modules/fflate/LICENSE'),
])).map((license) => license.toString().replaceAll('*/', '* /')).join('\n\n');
const webview = `${outputFiles[0].text}\nvar LodeWebviewPlugin = IronCalcSpreadsheets;\n`;
const code = `globalThis.LodePlugin = { default: {} };\n/*!\n${notices}\n*/`;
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
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)`);
