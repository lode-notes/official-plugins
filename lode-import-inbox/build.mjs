import { createHash } from 'node:crypto';
import { checkPluginPackageSize } from '../shared/package-size.mjs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build as buildSandbox } from 'esbuild';
import { build } from 'vite';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-import-inbox-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const root = fileURLToPath(new URL('.', import.meta.url));
const results = await build({
  root,
  configFile: false,
  plugins: [svelte()],
  build: {
    write: false, minify: true, target: ['chrome105', 'safari16.4'],
    lib: { entry: 'src/plugin.ts', name: 'ImportAndCapture', formats: ['iife'] },
  },
});
const output = (Array.isArray(results) ? results : [results]).flatMap(({ output }) => output);
const script = output.find(({ type }) => type === 'chunk');
const style = output.find(({ fileName }) => fileName.endsWith('.css'));
if (!script || !style) throw new Error('The plugin build must contain JavaScript and CSS.');
const css = String(style.source);
const webview = script.code + `\nvar LodeWebviewPlugin = { activate(api) {
  const result = ImportAndCapture.activate(api);
  api.addStyle(${JSON.stringify(css)});
  return result;
} };\n`;
const sandbox = await buildSandbox({
  absWorkingDir: root,
  entryPoints: ['src/project-importer/plugin.js'],
  inject: ['src/project-importer/sandbox-base64.js'],
  bundle: true, minify: true, format: 'iife', globalName: 'LodePlugin',
  platform: 'browser', target: 'es2022', write: false, legalComments: 'inline', metafile: true,
});
const lock = JSON.parse(await readFile(new URL('./package-lock.json', import.meta.url), 'utf8'));
const sandboxInputs = Object.keys(sandbox.metafile.inputs);
const webviewInputs = Object.keys(script.modules).map((path) => path.replaceAll('\\', '/'));
const dependencies = Object.keys(lock.packages).filter(Boolean);
const licensesFor = (paths) => Promise.all(paths
  .map(async (path) => {
    const directory = new URL('./' + path + '/', import.meta.url);
    const license = (await readdir(directory)).find((name) => /^licen[cs]e(?:\..+)?$/iu.test(name));
    if (!license) throw new Error('Missing redistribution license for ' + path);
    return path.replace(/^node_modules\//u, '') + ':\n' + await readFile(new URL(license, directory), 'utf8');
  }));
const importerLicense = await readFile(new URL('./src/project-importer/LICENSE', import.meta.url), 'utf8');
const notice = (licenses) => '/*\n' + licenses.join('\n').replaceAll('*/', '* /') + '\n*/\n';
const sandboxLicenses = await licensesFor(dependencies.filter((path) => sandboxInputs.some((input) => input.startsWith(path + '/'))));
const webviewLicenses = await licensesFor(dependencies.filter((path) => webviewInputs.some((input) => input.includes('/' + path + '/'))));
const code = notice([importerLicense, ...sandboxLicenses]) + sandbox.outputFiles[0].text;
const bundle = JSON.stringify({ format: 1, manifest, code, webview: notice(webviewLicenses) + webview }) + '\n';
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
