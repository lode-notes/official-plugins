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
const sdkPath = sdkDirectory.replaceAll('\\', '/') + '/';
const svgFontSubset = '\0lode-excalidraw-unused-svg-font-subset';
const mermaid = '\0lode-excalidraw-mermaid';
const english = (await readdir(join(sdkDirectory, 'locales'))).find((name) => /^en-[\w]+\.js$/.test(name));
if (!english) throw new Error('The pinned Excalidraw SDK is missing its English locale.');
const results = await build({
  root,
  configFile: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'lode-excalidraw-offline',
    enforce: 'pre',
    resolveId(id, importer) {
      if (!importer?.replaceAll('\\', '/').startsWith(sdkPath)) return;
      if (/^\.\/locales\/[\w-]+\.js$/.test(id)) return sdkPath + 'locales/' + english;
      if (/^\.\/subset-(?:worker|shared)\.chunk\.js$/.test(id)) return svgFontSubset;
      if (id === '@excalidraw/mermaid-to-excalidraw') return mermaid;
    },
    load(id) {
      if (id === mermaid) return `export function parseMermaidToExcalidraw() {
        throw new Error('Mermaid import is unavailable in this package.');
      }`;
      // PNG rendering uses native FontFace and canvas, with no SVG subsetting.
      if (id === svgFontSubset) return `
        export const WorkerUrl = undefined;
        export function subsetToBase64() { throw new Error('SVG font subsetting is unavailable in the PNG renderer.'); }
      `;
    },
    async transform(source, id) {
      if (!id.replaceAll('\\', '/').startsWith(sdkPath)) return;
      if (id.endsWith('/index.css') || id.endsWith('\\index.css')) {
        // Use the platform UI font and keep the fonts used in drawing elements.
        return source.replace(/@font-face\{font-family:Assistant;[^}]+\}/g, '')
          .replace(/--ui-font:[^;}]+/g, '--ui-font:system-ui,sans-serif');
      }
      if (!id.endsWith('.js')) return;
      // The CJK font alone exceeds the package limit. Remove the subset table
      // together with its asset declarations so the SDK uses system fallback.
      source = source.replace(/("\.\/fonts\/Xiaolai\/[\w-]+\.woff2";var [\w$]+=)\[\{uri:[\s\S]*?\];/, '$1[{uri:"local:"}];');
      for (const [literal, asset] of [...source.matchAll(/"(\.\/fonts\/[\w/-]+\.woff2)"/g)]) {
        if (asset.startsWith('./fonts/Xiaolai/')) continue;
        const uri = 'data:font/woff2;base64,' + (await readFile(join(sdkDirectory, asset))).toString('base64');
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
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

const output = (Array.isArray(results) ? results : [results]).flatMap(({ output }) => output);
const script = output.find(({ type }) => type === 'chunk');
const style = output.find(({ fileName }) => fileName.endsWith('.css'));
if (!script || !style) throw new Error('The plugin build must contain JavaScript and CSS.');
if (script.code.includes('./fonts/Xiaolai/')) throw new Error('Update the pinned Excalidraw CJK font adapter.');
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
