import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { browserPanel } from './src/panel.js';
import { localeCode, translator } from './src/i18n.js';

const read = (file) => readFile(new URL(file, import.meta.url), 'utf8');
const manifest = JSON.parse(await read('manifest.json'));
const catalogs = {};
for (const file of (await readdir(new URL('src/locales/', import.meta.url))).sort()) {
  if (file.endsWith('.json')) catalogs[file.slice(0, -5)] = JSON.parse(await read(`src/locales/${file}`));
}
const code = `/*\n${await read('LICENSE')}*/
${localeCode}
${translator}
${browserPanel}
const catalogs = ${JSON.stringify(catalogs)};
globalThis.LodePlugin = { default: { panels: { 'browser-editor': (context) =>
  browserPanel(context, translator(catalogs[localeCode(context.settings.language)] ?? {}))
} } };
`;
const { id, name, author, description, version, apiVersion } = manifest;
const asset = `${id}-${version}.lode-plugin`;
const tag = `lode-browser-editor-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) {
  throw new Error(`Release tag must be ${tag}.`);
}
const bundle = `${JSON.stringify({ format: 1, manifest, code })}\n`;
const dist = new URL('dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion, tag, asset,
  repository: process.env.GITHUB_REPOSITORY ?? 'lode-notes/official-plugins',
  sha256: createHash('sha256').update(bundle).digest('hex'),
}, null, 2)}\n`);
