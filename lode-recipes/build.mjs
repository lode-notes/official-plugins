import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const source = await readFile(new URL('./plugin.js', import.meta.url), 'utf8');
const localeDir = new URL('./src/locales/', import.meta.url);
const localeFiles = (await readdir(localeDir)).filter((name) => name.endsWith('.json')).sort();
const locales = Object.fromEntries(await Promise.all(localeFiles.map(async (file) => {
  const catalog = await readFile(new URL(file, localeDir), 'utf8');
  return [file.slice(0, -5), JSON.parse(catalog)];
})));
const code = `const recipeLocales = ${JSON.stringify(locales)};\n${source}`;
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-recipes-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);
const asset = `${id}-${version}.lode-plugin`;
const bundle = `${JSON.stringify({ format: 1, manifest, code })}\n`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion, repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${Buffer.byteLength(bundle)} bytes)\nSHA-256: ${sha256}`);
