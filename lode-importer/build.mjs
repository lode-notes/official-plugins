import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-importer-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) {
  throw new Error(`Release tag must be ${tag}.`);
}
const result = await build({
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  entryPoints: ['src/plugin.js'], bundle: true, minify: true, format: 'iife', globalName: 'LodePlugin',
  inject: ['src/sandbox-base64.js'],
  platform: 'browser', target: 'es2022', write: false, legalComments: 'inline',
});
const asset = `${id}-${version}.lode-plugin`;
const lock = JSON.parse(await readFile(new URL('./package-lock.json', import.meta.url), 'utf8'));
const licenses = await Promise.all(Object.entries(lock.packages).filter(([path, dependency]) => path && !dependency.dev)
  .map(async ([path]) => {
    const directory = new URL('./' + path + '/', import.meta.url);
    const license = (await readdir(directory)).find((name) => /^licen[cs]e(?:\..+)?$/iu.test(name));
    if (!license) throw new Error('Missing redistribution license for ' + path);
    return path.replace(/^node_modules\//u, '') + ':\n' + await readFile(new URL(license, directory), 'utf8');
  }));
const code = '/*\n' + licenses.join('\n').replaceAll('*/', '* /') + '\n*/\n' + result.outputFiles[0].text;
const bundle = `${JSON.stringify({ format: 1, manifest, code })}\n`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
