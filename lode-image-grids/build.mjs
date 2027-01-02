import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const license = (await readFile(new URL('./LICENSE', import.meta.url), 'utf8')).trim();
const sources = await Promise.all([
  'grids.js', 'image-edit.js', 'optimizer.js', 'image-recognition.js', 'image-search-cache.js', 'image-search.js', 'webview.js',
]
  .map((file) => readFile(new URL(file, import.meta.url), 'utf8')));
const worker = await readFile('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'utf8');
const markup = await build({
  entryPoints: ['markup.js'], bundle: true, write: false, globalName: 'Markup',
  minify: true, legalComments: 'inline', define: {
    'import.meta.url': '"file:///pdf.mjs"', PDF_WORKER: JSON.stringify(worker),
  },
});
const notices = await Promise.all(['pdfjs-dist/LICENSE','pdf-lib/LICENSE.md'].map(async path =>
  `${path}\n${await readFile(`node_modules/${path}`, 'utf8')}`));
const webview = `/*\n${license}\n${notices.join('\n')}\n*/\n${markup.outputFiles[0].text}\nconst { t } = Markup;\n${sources.join('\n')}`;
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-image-grids-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const asset = `${id}-${version}.lode-plugin`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, webview })}\n`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
