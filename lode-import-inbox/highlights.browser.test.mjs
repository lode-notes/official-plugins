import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createServer } from 'vite';

const app = process.env.LODE_APP_DIR ? resolve(process.env.LODE_APP_DIR) : fileURLToPath(new URL('../../Lode/', import.meta.url));
const requireApp = createRequire(resolve(app, 'package.json'));
const { chromium , devices } = requireApp('playwright-core');
const listing = JSON.parse(readFileSync(new URL('./dist/catalog-entry.json', import.meta.url), 'utf8'));
const bundle = JSON.parse(readFileSync(new URL('./dist/' + listing.asset, import.meta.url), 'utf8'));

for (const mobile of [false, true]) test(`syncs after install and resumes across reloads on ${mobile ? 'mobile' : 'desktop'}`, { timeout: 120_000 }, async () => {
  const server = await createServer({ root: app, server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage(mobile ? devices['Pixel 7'] : {});
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ manifest, webview, listing, mobile }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = mobile ? '/private/Projects/Reading smoke' : 'C:/Reading smoke';
      if (mobile) localStorage.setItem('lode.recent-vaults.v1', JSON.stringify([root]));
      localStorage.setItem('lode.reading-highlight-sync.v1.' + JSON.stringify(root), 'Exports');
      const dirs = new Set([root]);
      const files = new Map();
      const handles = new Map();
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      let stamp = 0;
      let rid = 0;
      const save = (path, bytes) => files.set(path, { bytes, mtime: new Date(Date.UTC(2026, 0, 1) + ++stamp * 1000).toISOString() });
      const info = (path) => {
        const file = files.get(path);
        if (!file && !dirs.has(path)) throw new Error('Missing ' + path);
        return { isFile: Boolean(file), isDirectory: !file, isSymlink: false, size: file?.bytes.length ?? 0,
          mtime: file?.mtime ?? '2026-01-01T00:00:00Z', birthtime: '2026-01-01T00:00:00Z' };
      };
      function write(name, text) {
        const path = root + '/' + name;
        dirs.add(path.slice(0, path.lastIndexOf('/')));
        save(path, encoder.encode(text));
      }
      write('Home.md', '# Home');
      window.fixture = {
        write,
        notes: () => [...files].filter(([path]) => path.startsWith(root + '/Library/Highlights/') && path.endsWith('.md'))
          .map(([path, file]) => ({ name: path.slice(root.length + 1), text: decoder.decode(file.bytes), stamp: file.mtime })),
        snapshot: () => ({ dirs: [...dirs], files: [...files].map(([path, file]) => [path, [...file.bytes]]) }),
        restore: (snapshot) => {
          for (const path of snapshot.dirs) dirs.add(path);
          for (const [path, bytes] of snapshot.files) save(path, Uint8Array.from(bytes));
        },
      };
      const snapshot = sessionStorage.getItem('fixture.snapshot');
      if (snapshot) window.fixture.restore(JSON.parse(snapshot));
      const installedKey = 'fixture.workflow.installed';
      const plugin = {
        manifest, sha256: listing.sha256, official: true, blocked: false, settings: {}, previousVersion: null,
        catalog: listing.repository, repository: listing.repository,
      };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command, args = {}) => {
          const { path, rid: handle } = args;
          switch (command) {
            case 'take_capture_request': return [];
            case 'mobile_projects': return args.action.type === 'list' ? ['Reading smoke'] : root;
            case 'select_project_folder': return root;
            case 'plugin:path|join': return args.paths.join('/').replaceAll('\\', '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return files.has(path) || dirs.has(path);
            case 'plugin:fs|mkdir': dirs.add(path); return;
            case 'plugin:fs|read_dir':
              return [...dirs, ...files.keys()].filter((key) => key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/'))
                .map((key) => ({ name: key.slice(path.length + 1), ...info(key) }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return info(path);
            case 'plugin:fs|fstat': return info(handles.get(handle).path);
            case 'plugin:fs|read_file': return [...files.get(path).bytes];
            case 'plugin:fs|open':
              if (args.options?.createNew) {
                if (files.has(path)) throw new Error('File exists');
                save(path, new Uint8Array());
              }
              info(path);
              handles.set(++rid, { path, offset: 0 });
              return rid;
            case 'plugin:fs|read': {
              const file = handles.get(handle);
              const bytes = files.get(file.path).bytes.slice(file.offset, file.offset + args.len);
              file.offset += bytes.length;
              const count = new Uint8Array(8);
              new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
              return [...bytes, ...count];
            }
            case 'plugin:fs|write': {
              const file = handles.get(handle);
              save(file.path, Uint8Array.from([...files.get(file.path).bytes, ...args.data]));
              return args.data.length;
            }
            case 'plugin:resources|close': handles.delete(handle); return;
            case 'plugin:fs|remove': files.delete(path); return;
            case 'save_project_text': {
              const current = decoder.decode(files.get(path).bytes);
              if (current !== args.previous) return current;
              save(path, encoder.encode(args.markdown));
              return null;
            }
            case 'plugin:fs|rename':
              files.set(args.newPath, files.get(args.oldPath));
              files.delete(args.oldPath);
              return;
            case 'community_settings': return { enabled: true, safeMode: false, officialRepository: listing.repository };
            case 'community_plugins': return localStorage.getItem(installedKey) ? [plugin] : [];
            case 'community_catalog': return { plugins: [listing], stale: false };
            case 'community_install':
              if (args.source.kind !== 'catalog' || args.source.id !== manifest.id || args.source.sha256 !== listing.sha256) {
                throw new Error('Expected the official catalog package.');
              }
              localStorage.setItem(installedKey, 'true');
              return plugin;
            case 'community_activate_webview': {
              if (args.id !== manifest.id || args.sha256 !== listing.sha256 || !localStorage.getItem(installedKey)) {
                throw new Error('Expected the installed plugin release.');
              }
              const load = new Function(webview + '\nreturn LodeWebviewPlugin;');
              window.dispatchEvent(new CustomEvent('lode:trusted-plugin:' + args.token, { detail: load }));
              return;
            }
            default: return null;
          }
        },
      };
    }, { manifest: bundle.manifest, webview: bundle.webview, listing, mobile });
    const command = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    const openProject = async () => {
      await page.getByRole('button', { name: 'Open project', exact: true }).click({ timeout: 40_000 });
      await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    };
    const dialog = page.getByRole('dialog', { name: 'Reading Highlight Sync' });
    const book = { title: 'A Book', author: 'A Reader', entries: [{ sort: 'highlight', text: 'An original quote', page: 9, time: 1555555555 }] };
    const update = { ...book, entries: [...book.entries, { sort: 'highlight', text: 'A later quote', page: 12, time: 1666666666 }] };
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
    if (!mobile) await openProject();
    await page.locator('.cm-content').filter({ hasText: 'Home' }).first().waitFor({ timeout: 40_000 });
    await command('Manage plugins');
    const official = page.getByRole('dialog', { name: 'Official plugins' });
    const settings = official.getByRole('article', { name: 'Import & Capture' });
    await official.getByLabel('Search official plugins').fill('Import & Capture');
    const listingButton = official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Import & Capture/ });
    await official.getByRole('button', { name: 'Load plugin catalog' }).click();
    await listingButton.click();
    await settings.getByRole('button', { name: 'Install', exact: true }).click();
    await page.getByRole('button', { name: 'Enable and trust', exact: true }).click();
    const backgroundGrant = settings.getByRole('checkbox', { name: 'Grant permission to make project changes from event hooks' });
    await backgroundGrant.and(page.locator(':enabled')).click();
    await backgroundGrant.and(page.locator(':checked')).waitFor();
    await official.getByRole('button', { name: 'Close dialog' }).click();
    await command('Open Reading Highlight Sync');
    assert.equal(await dialog.getByLabel('Export folder').inputValue(), 'Exports');
    assert.equal(await dialog.getByRole('button', { name: 'Sync now' }).count(), 0);
    await dialog.getByRole('button', { name: 'Watch folder', exact: true }).click();
    await dialog.getByText('No JSON exports found.', { exact: false }).waitFor();
    await dialog.getByRole('button', { name: 'Close dialog' }).click();
    await command('Manage plugins');
    await listingButton.click();
    const preferences = settings.getByRole('button', { name: 'Settings for Import & Capture' });
    await preferences.click();
    await settings.getByLabel('Highlight destination folder').fill('Library/Highlights');
    await settings.getByLabel('Export filename starts with').fill('BOOK');
    const saveHighlights = settings.locator('form').filter({ has: page.getByLabel('Highlight destination folder') })
      .getByRole('button', { name: 'Save settings' });
    await saveHighlights.click();
    await settings.getByRole('button', { name: 'Pause watching' }).click();
    await settings.getByText('Paused.', { exact: false }).waitFor();
    await settings.getByRole('button', { name: 'Resume watching' }).click();
    await official.getByRole('button', { name: 'Close dialog' }).click();
    await page.evaluate((book) => {
      window.fixture.write('Exports/book.json', JSON.stringify(book));
      window.fixture.write('Exports/book-broken.json', '{');
      window.fixture.write('Exports/unrelated.json', '{');
      window.fixture.write('Exports/other.txt', 'ignore');
    }, book);
    await page.waitForFunction(() => window.fixture.notes().some(({ text }) => text.includes('An original quote')));
    const [first] = await page.evaluate(() => window.fixture.notes());
    await command('Manage plugins');
    await listingButton.click();
    if (await preferences.getAttribute('aria-expanded') === 'false') {
      await preferences.click();
    }
    await settings.getByText('1 book updated, 1 highlight added, 1 file failed.', { exact: false }).waitFor();
    await settings.getByLabel('Highlight destination folder').fill('New highlights');
    await saveHighlights.click();
    await settings.getByText('New highlights', { exact: true }).waitFor();
    const unchangedRetry = '0 books updated, 0 highlights added, 1 file failed.';
    await settings.getByText(unchangedRetry, { exact: false }).waitFor();
    await official.getByRole('button', { name: 'Close dialog' }).click();
    await command('Open Reading Highlight Sync');
    await page.evaluate(({ first, update }) => {
      window.fixture.write(first.name, first.text + '\nMy own annotation.\n');
      window.fixture.write('Exports/book.json', JSON.stringify(update));
      window.fixture.write('Exports/Book-copy.JSON', JSON.stringify({ ...update, entries: [...update.entries,
        { sort: 'highlight', text: 'A highlight from the copy', page: 15, time: 1666666777 }] }));
    }, { first, update });
    await dialog.getByText('Waiting for 2 new or changed exports to settle.', { exact: false }).waitFor();
    assert.equal(await dialog.getByText(unchangedRetry, { exact: false }).count(), 1);
    await dialog.getByText('1 book updated, 2 highlights added, 0 files failed.', { exact: false }).waitFor();
    await dialog.getByRole('button', { name: 'Sync now' }).click();
    await dialog.getByText(unchangedRetry, { exact: false }).waitFor();
    await dialog.getByText('Could not sync 1 of 3 exports.', { exact: false }).waitFor();
    const [saved, ...others] = await page.evaluate(() => window.fixture.notes());
    assert.equal(others.length, 0);
    assert.ok(!(await page.evaluate(() => window.fixture.snapshot().files)).some(([path]) => path.includes('/New highlights/')));
    assert.equal(saved.text.match(/An original quote/gu)?.length, 1);
    assert.equal(saved.text.match(/A later quote/gu)?.length, 1);
    assert.equal(saved.text.match(/A highlight from the copy/gu)?.length, 1);
    assert.match(saved.text, /My own annotation\./u);
    await dialog.getByRole('button', { name: 'A Book', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('.cm-content').filter({ hasText: 'A later quote' }).first().waitFor();

    await page.evaluate(() => sessionStorage.setItem('fixture.snapshot', JSON.stringify(window.fixture.snapshot())));
    await page.reload();
    const picker = page.locator('dialog[data-dialog="recent-vaults"][open]');
    const editor = page.locator('.cm-content').filter({ hasText: /Home|A later quote/ }).first();
    const open = page.getByRole('button', { name: 'Open project', exact: true }).first();
    await (mobile ? picker.or(editor) : picker.or(editor).or(open)).first().waitFor();
    if (await picker.isVisible()) await picker.getByRole('button', { name: /Reading smoke/ }).first().click();
    else if (!mobile && !await editor.isVisible()) await openProject();
    await editor.waitFor();
    await command('Open Reading Highlight Sync');
    assert.equal(await dialog.getByLabel('Export folder').inputValue(), 'Exports');
    await dialog.getByRole('list', { name: 'Export errors' }).getByText('book-broken.json').waitFor();
    assert.equal(await dialog.getByRole('list', { name: 'Export errors' }).getByText('unrelated.json').count(), 0);
    assert.equal((await page.evaluate(() => window.fixture.notes()))[0].text, saved.text);
    await dialog.getByRole('button', { name: 'Stop watching' }).click();
    assert.equal(await dialog.getByRole('button', { name: 'Sync now' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
