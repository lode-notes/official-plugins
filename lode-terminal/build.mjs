import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

const directory = process.argv[2];
if (!directory) throw new Error('Pass the directory containing the platform helpers to the build command.');

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
const { id, name, author, description, version, apiVersion } = manifest;
const tag = `lode-terminal-v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`Release tag must be ${tag}.`);

const asset = `${id}-${version}.lode-plugin`;
const platforms = ['windows-x86_64.exe', 'linux-x86_64', 'linux-aarch64', 'macos-x86_64', 'macos-aarch64'];
const helpers = {};
for (const platform of platforms) {
  const filename = `lode-terminal-${platform}`;
  const executable = await readFile(join(directory, filename));
  const compressed = brotliCompressSync(executable, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } });
  helpers[filename] = compressed.toString('base64');
}
const licenses = (await Promise.all(['LICENSE', 'LICENSE.portable-pty'].map((file) => readFile(new URL(file, import.meta.url), 'utf8')))).join('\n');
// Lode handles this official command in the desktop host. The package has no sandbox hooks.
const code = 'globalThis.LodePlugin = { default: {} };';
const bundle = `${JSON.stringify({ format: 1, manifest, code, terminalEngine: { helpers, licenses } })}\n`;
const bytes = Buffer.byteLength(bundle);
if (bytes > 2 * 1024 * 1024) throw new Error(`Project Terminal exceeds Lode’s 2 MiB package limit (${bytes} bytes).`);

const sha256 = createHash('sha256').update(bundle).digest('hex');
const dist = new URL('./dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL(asset, dist), bundle);
await writeFile(new URL('catalog-entry.json', dist), `${JSON.stringify({
  id, name, author, description, version, apiVersion, repository: 'lode-notes/official-plugins', tag, asset, sha256,
}, null, 2)}\n`);
console.log(`${asset} (${bytes} bytes)\nSHA-256: ${sha256}`);
