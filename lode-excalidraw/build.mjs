import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-excalidraw-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const sdkEntry = fileURLToPath(import.meta.resolve('@excalidraw/excalidraw'));
const sdkDirectory = dirname(sdkEntry);
const sdkSource = await readFile(sdkEntry, 'utf8');

// Use the pinned SDK's public exports but follow their re-exports directly. The
// package's entry also initializes the editor UI, its translations, and Mermaid.
function rendererExport(name) {
  const exports = /\bexport\{([^{}]+)\};?\s*$/.exec(sdkSource)?.[1];
  const alias = exports?.split(',').find((entry) => entry.endsWith(` as ${name}`))?.split(' as ')[0];
  for (const [, imports, source] of sdkSource.matchAll(/\bimport\{([^{}]+)\}from"(\.\/chunk-[\w]+\.js)"/g)) {
    const original = imports.split(',').find((entry) => entry.endsWith(` as ${alias}`))?.split(' as ')[0];
    if (original) return `export { ${original} as ${name} } from ${JSON.stringify(join(sdkDirectory, source).replaceAll('\\', '/'))};`;
  }
  throw new Error(`The pinned Excalidraw SDK no longer exposes ${name} from its renderer chunk.`);
}

const renderer = '\0lode-excalidraw-renderer';
const svgFontSubset = '\0lode-excalidraw-unused-svg-font-subset';
const results = await build({
  root,
  configFile: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'lode-excalidraw-renderer',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === '@excalidraw/excalidraw') return renderer;
      if (importer?.replaceAll('\\', '/').startsWith(sdkDirectory.replaceAll('\\', '/') + '/') && /^\.\/subset-(?:worker|shared)\.chunk\.js$/.test(id)) return svgFontSubset;
    },
    load(id) {
      if (id === renderer) return ['exportToBlob', 'getNonDeletedElements'].map(rendererExport).join('\n');
      // PNG rendering uses native FontFace and canvas, with no SVG subsetting.
      if (id === svgFontSubset) return `
        export const WorkerUrl = undefined;
        export function subsetToBase64() { throw new Error('SVG font subsetting is unavailable in the PNG renderer.'); }
      `;
    },
    async transform(source, id) {
      if (!id.replaceAll('\\', '/').startsWith(sdkDirectory.replaceAll('\\', '/') + '/')) return;
      for (const [literal, asset] of [...source.matchAll(/"(\.\/fonts\/[\w/-]+\.woff2)"/g)]) {
        // Xiaolai alone is larger than the plugin budget. The OS supplies its CJK fallback.
        const uri = asset.startsWith('./fonts/Xiaolai/') ? 'local:'
          : 'data:font/woff2;base64,' + (await readFile(join(sdkDirectory, asset))).toString('base64');
        source = source.replace(literal, JSON.stringify(uri));
      }
      return source;
    },
  }],
  build: {
    write: false,
    minify: true,
    target: ['chrome105', 'safari16.4'],
    lib: { entry: 'src/plugin.ts', name: 'OfficialPlugin', formats: ['iife'] },
  },
});

const output = (Array.isArray(results) ? results : [results]).flatMap(({ output }) => output);
const script = output.find(({ type }) => type === 'chunk');
const style = output.find(({ fileName }) => fileName.endsWith('.css'));
if (!script || !style) throw new Error('The plugin build must contain JavaScript and CSS.');
const notices = [await readFile(join(root, 'THIRD-PARTY-NOTICES.txt'), 'utf8')];
const bundledPackages = new Set();
for (const [id, module] of Object.entries(script.modules)) {
  if (!module.renderedLength) continue;
  const path = id.replaceAll('\\', '/').replace(/^\0/, '');
  const dependency = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(path)?.[1];
  if (dependency && dependency !== dirname(dirname(sdkDirectory)).replaceAll('\\', '/')) bundledPackages.add(dependency);
}
for (const dependency of [...bundledPackages].sort()) {
  const licenseFiles = (await readdir(dependency)).filter((file) => /^(?:licen[cs]e|copying|notice)(?:[.-]|$)/i.test(file));
  const packageInfo = JSON.parse(await readFile(join(dependency, 'package.json'), 'utf8'));
  for (const file of licenseFiles.sort()) {
    notices.push(`${packageInfo.name} ${packageInfo.version} (${file})\n\n${await readFile(join(dependency, file), 'utf8')}`);
  }
}
const webview = `/*\n${notices.join('\n').replaceAll('*/', '* /')}\n*/\n` + script.code + `\nvar LodeWebviewPlugin = { activate(api) {
  const result = OfficialPlugin.activate(api);
  api.addStyle(${JSON.stringify(String(style.source))});
  return result;
} };\n`;
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = JSON.stringify({ format: 1, manifest, code, webview }) + '\n';
const size = Buffer.byteLength(bundle);
if (size > 2 * 1024 * 1024) throw new Error(`The ${size}-byte package exceeds Lode’s 2 MiB limit.`);

const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = join(root, 'dist');
await mkdir(dist, { recursive: true });
await writeFile(join(dist, asset), bundle);
await writeFile(join(dist, 'catalog-entry.json'), JSON.stringify({
  id, name, author, description, apiVersion, version, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  tag, asset, sha256,
}, null, 2) + '\n');
console.log(`${asset} (${size} bytes)`);
