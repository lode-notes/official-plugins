import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, get as httpGet } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { chromium } from 'playwright-core';
import { browserServer } from './src/server.mjs';

const password = 'browser-test-password-00001';
const projectKey = 'browser-test-project-01';
const executablePath = [
  process.env.LODE_TEST_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  chromium.executablePath(),
].find((path) => path && existsSync(path));

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'lode-browser-editor-'));
  const folder = join(directory, 'project');
  await mkdir(join(folder, 'sub'), { recursive: true });
  await mkdir(join(folder, '.private'));
  await writeFile(join(folder, 'sub', 'Café.md'), 'Original\n');
  await writeFile(join(folder, 'Extra.md'), 'Second note\n');
  await writeFile(join(folder, '.private', 'Private.md'), 'Hidden\n');
  await writeFile(join(folder, 'plain.txt'), 'Not Markdown\n');
  await writeFile(join(directory, 'Outside.md'), 'Outside\n');
  const relay = createServer().listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const address = `http://127.0.0.1:${relay.address().port}`;
  const server = browserServer({ folder, address, password, projectKey });
  relay.on('request', (req, res) => server.emit('request', req, res));
  t.after(async () => {
    relay.closeAllConnections();
    await new Promise((resolve) => relay.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  return { address, directory, folder };
}

test('the API scopes notes, checks revisions, and handles a repeated save', async (t) => {
  const { address, directory, folder } = await fixture(t);
  const auth = `Basic ${Buffer.from(`lode:${password}`).toString('base64')}`;
  const get = (path, headers = {}) => fetch(`${address}${path}`, {
    headers: { Authorization: auth, ...headers },
  });
  assert.equal((await fetch(`${address}/api/project`)).status, 401);
  const wrongHost = await new Promise((resolve, reject) => {
    httpGet(`${address}/api/project`, { headers: { Host: 'other.test', Authorization: auth } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(wrongHost, 421);
  if (process.platform !== 'win32') await symlink(join(directory, 'Outside.md'), join(folder, 'Linked.md'));
  const { id, paths } = await (await get('/api/project')).json();
  assert.deepEqual(paths, ['Extra.md', 'sub/Café.md']);

  const note = (path, project = id) => `/api/note?${new URLSearchParams({ path, project })}`;
  for (const path of ['../Outside.md', '.private/Private.md', 'plain.txt', 'C:\\Outside.md']) {
    assert.equal((await get(note(path))).status, 400);
  }
  assert.equal((await get(note('Linked.md'))).status, 404);
  assert.equal((await get(note('Extra.md', 'wrong-project'))).status, 412);
  const endpoint = note('sub/Café.md');
  const original = await (await get(endpoint)).json();
  const put = (base, text, origin = address) => fetch(`${address}${endpoint}`, {
    method: 'PUT', headers: { Authorization: auth, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ base, text }),
  });
  assert.equal((await put(original.revision, 'Rejected', 'https://other.test')).status, 403);
  assert.equal((await put(original.revision, 'x'.repeat(1024 * 1024 + 1))).status, 413);
  const file = join(folder, 'sub', 'Café.md');
  await writeFile(file, 'Desktop edit\n');
  const conflict = await put(original.revision, 'Browser edit\n');
  assert.equal(conflict.status, 409);
  const { conflict: remote } = await conflict.json();
  assert.equal(remote.text, 'Desktop edit\n');
  assert.equal(await readFile(file, 'utf8'), remote.text);

  const accepted = await put(remote.revision, 'Merged edit\n');
  assert.equal(accepted.status, 200);
  const retry = await put(remote.revision, 'Merged edit\n');
  assert.deepEqual(await retry.json(), await accepted.json());
  assert.equal(await readFile(file, 'utf8'), 'Merged edit\n');
  await rm(file);
  assert.deepEqual(await (await put(remote.revision, 'Deleted draft')).json(), { conflict: null });
  const shell = await get('/sw.js');
  assert.equal(shell.status, 200);
  assert.doesNotMatch(await shell.text(), /CACHE_VERSION|SHELL_PATHS|\/api\//);
});

test('the installable package exposes its sandbox panel with no grants', async () => {
  execFileSync(process.execPath, ['build.mjs']);
  const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
  const pkg = JSON.parse(await readFile(`dist/${manifest.id}-${manifest.version}.lode-plugin`, 'utf8'));
  const sandbox = {};
  runInNewContext(pkg.code, sandbox);
  const run = sandbox.LodePlugin.default.panels['browser-editor'];
  const blocks = run({ settings: { server: 'https://notes.example.test', language: 'Spanish' } }).blocks;
  assert.deepEqual(pkg.manifest, manifest);
  assert.deepEqual(pkg.manifest.permissions, []);
  assert.equal(blocks.at(-1).label, 'Dirección del servidor');
  assert.equal(blocks.at(-1).value, 'https://notes.example.test');
});

test('cached notes survive offline reload and reconcile safely on reconnect', {
  skip: !executablePath && 'Set LODE_TEST_BROWSER to run the Chromium PWA check.',
  timeout: 60_000,
}, async (t) => {
  const { address, folder } = await fixture(t);
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ httpCredentials: { username: 'lode', password }, locale: 'en-US' });
  const page = await context.newPage();
  await page.goto(address);
  const cdp = await context.newCDPSession(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const installability = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installability.installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito'), []);
  await page.getByRole('button', { name: 'Cache all notes' }).click();
  await page.getByRole('status').getByText('Up to date. Cached notes are available offline.').waitFor();
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Extra.md', exact: true }).click();
  assert.equal(await page.locator('#editor').inputValue(), 'Second note\n');
  await page.getByRole('button', { name: 'sub/Café.md', exact: true }).click();
  await page.locator('#editor').fill('Offline draft\n');
  await page.getByRole('button', { name: 'sub/Café.md — pending' }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'sub/Café.md — pending' }).click();
  assert.equal(await page.locator('#editor').inputValue(), 'Offline draft\n');
  await page.getByRole('button', { name: 'Extra.md', exact: true }).click();
  await page.locator('#editor').fill('Uncontested draft\n');
  await page.getByRole('button', { name: 'Extra.md — pending' }).waitFor();
  const file = join(folder, 'sub', 'Café.md');
  await writeFile(file, 'Changed on desktop\n');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Sync now' }).click();
  await page.getByRole('button', { name: 'sub/Café.md — conflict' }).click();
  assert.equal(await readFile(join(folder, 'Extra.md'), 'utf8'), 'Uncontested draft\n');
  assert.equal(await page.locator('#editor').inputValue(), 'Offline draft\n');
  await page.getByText('Server version', { exact: true }).click();
  await page.getByText('Changed on desktop', { exact: true }).waitFor();
  assert.equal(await readFile(file, 'utf8'), 'Changed on desktop\n');
  await page.locator('#editor').fill('Merged both edits\n');
  await page.getByRole('button', { name: 'Save my edited version' }).click();
  await page.getByRole('button', { name: 'sub/Café.md', exact: true }).waitFor();
  assert.equal(await readFile(file, 'utf8'), 'Merged both edits\n');
});
