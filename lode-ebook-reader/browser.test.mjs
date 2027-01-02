import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { fixture } from './fixture.mjs';

const app = process.env.LODE_APP_DIR ? resolve(process.env.LODE_APP_DIR) : fileURLToPath(new URL('../../Lode/', import.meta.url));
const { chromium, devices } = createRequire(resolve(app, 'package.json'))('playwright-core');
const { createServer } = await import(pathToFileURL(resolve(app, 'node_modules/vite/dist/node/index.js')).href);
const entry = JSON.parse(readFileSync(new URL('dist/catalog-entry.json', import.meta.url), 'utf8'));
const bundle = JSON.parse(readFileSync(new URL(`dist/${entry.asset}`, import.meta.url), 'utf8'));

async function withLode({ mobile = false, trusted = true, settings = {} } = {}, check) {
  const server = await createServer({ root: app, cacheDir: 'node_modules/.vite-reader', server: { port: 0, strictPort: false, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage(mobile ? devices['Pixel 7'] : { viewport: { width: 1280, height: 870 }, locale: 'en-US' });
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ manifest, webview, sha256, mobile, trusted, settings, epub }) => {
      const root = mobile ? '/private/Projects/Reading fixture' : 'C:/Reading fixture';
      const fence = String.fromCharCode(96).repeat(3);
      const section = '\n\nA long reading passage for following along with the scroll. '.repeat(10) +
        '\n\n' + fence + 'js\nconst rows = Array.from({ length: 24 });\nfor (const row of rows) {\n  console.log(row);\n}\n' + fence +
        '\n\n| Task | Time |\n| --- | --- |\n| Read | 10 min |\n| Practice | 5 min |\n';
      const encoder = new TextEncoder();
      const files = new Map([
        [`${root}/00 Reading.md`, encoder.encode('# Reading fixture' + section.repeat(6))],
        [`${root}/Short.md`, encoder.encode('# Short\n\nThis note fits.')],
        [`${root}/Guide.epub`, new Uint8Array(epub)],
      ]);
      const handles = new Map();
      let nextHandle = 0;
      const metadata = (path) => ({
        size: files.get(path)?.length ?? 0, isFile: files.has(path), isDirectory: path === root, isSymlink: false, mtime: null,
      });
      const repository = 'lode-notes/official-plugins';
      const plugin = { manifest, sha256, official: true, blocked: false, settings, previousVersion: null, repository, catalog: repository };
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
        project: root, id: manifest.id, fingerprint: sha256, permissions: trusted ? manifest.permissions : [],
      }]));
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command, args = {}) {
          const { path, rid } = args;
          switch (command) {
            case 'mobile_projects': return args.action.type === 'list' ? ['Reading fixture'] : root;
            case 'select_project_folder': case 'plugin:dialog|open': return root;
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return root === path || files.has(path);
            case 'plugin:fs|read_dir': return path === root
              ? [...files.keys()].map((file) => ({ name: file.slice(root.length + 1), ...metadata(file) })) : [];
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
            case 'plugin:fs|read_file': return [...(files.get(path) ?? [])];
            case 'plugin:fs|open':
              if (args.options?.write) throw new Error('The test fixture is read-only.');
              handles.set(++nextHandle, { path, offset: 0 });
              return nextHandle;
            case 'plugin:fs|fstat': return metadata(handles.get(rid).path);
            case 'plugin:fs|read': {
              const file = handles.get(rid);
              const part = (files.get(file.path) ?? new Uint8Array()).slice(file.offset, file.offset + args.len);
              file.offset += part.length;
              const response = new Uint8Array(part.length + 8);
              response.set(part);
              new DataView(response.buffer).setBigUint64(part.length, BigInt(part.length));
              return response;
            }
            case 'plugin:resources|close': handles.delete(rid); return;
            case 'community_settings': return { enabled: false, safeMode: false, officialRepository: repository };
            case 'community_plugins': return [structuredClone(plugin)];
            case 'community_catalog': return { plugins: [], stale: false };
            case 'community_activate_webview': {
              const load = new Function('lodeCodeMirror', webview + '\nreturn LodeWebviewPlugin;');
              window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail: (modules) => ({
                activate(api) {
                  const workspace = Object.create(api.workspace);
                  workspace.registerFileViewer = (extension, ...args) => {
                    const dispose = api.workspace.registerFileViewer(extension, ...args);
                    window.readerExtension = extension;
                    return dispose;
                  };
                  load(modules).activate({ ...api, workspace });
                  window.autoScrollPlatform = api.platform;
                },
              }) }));
              return;
            }
            default: return null;
          }
        },
      };
    }, { manifest: bundle.manifest, webview: bundle.webview, sha256: entry.sha256, mobile, trusted, settings, epub: [...await fixture()] });

    const search = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>' + name);
      return page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) });
    };
    const run = async (name) => (await search(name)).click();
    const note = page.locator('[data-note-path="00 Reading.md"]');
    const viewport = note.locator('[data-lode-part="reading-pane"]');
    const openProject = async () => {
      const open = page.getByRole('button', { name: 'Open project', exact: true }).first();
      await open.or(note).first().waitFor({ timeout: 45_000 });
      if (!await note.count()) {
        await open.click();
        await page.getByRole('dialog').getByRole('button', { name: mobile ? 'Reading fixture' : 'Open folder…', exact: true }).click();
      }
      await note.waitFor();
      if (trusted) {
        await page.waitForFunction(() => window.autoScrollPlatform);
        assert.equal(await page.evaluate(() => window.autoScrollPlatform), mobile ? 'mobile' : 'desktop');
        assert.equal(await page.evaluate(() => window.readerExtension), 'epub');
      }
      if (await note.getAttribute('data-note-view') !== 'read') await run('Switch to Read');
      await viewport.getByRole('article', { name: 'Markdown preview' }).waitFor();
    };
    const restart = async () => {
      await page.reload();
      await openProject();
    };
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
    await openProject();
    await check(page, { search, run, viewport, restart });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
}

test('Reading view handles playback, restores preferences after reload, and stops on navigation', { timeout: 90_000 }, () =>
  withLode({}, async (page, { run, viewport, restart }) => {
    await run('Start auto-scroll');
    const toolbar = viewport.getByRole('group', { name: 'Auto-scroll controls' });
    const pace = toolbar.getByRole('spinbutton', { name: 'Words/min' });
    await toolbar.getByRole('button', { name: 'Pause' }).waitFor();
    await page.waitForFunction(() => document.querySelector('[data-lode-auto-scroll-reading]').scrollTop > 4);
    await viewport.press('Space');
    await toolbar.getByRole('button', { name: 'Resume' }).waitFor();
    const paused = await viewport.evaluate(async (element) => {
      const before = element.scrollTop;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return [before, element.scrollTop];
    });
    assert.equal(paused[0], paused[1]);
    await viewport.press('Equal');
    assert.equal(await pace.inputValue(), '180');
    await viewport.press('Minus');
    assert.equal(await pace.inputValue(), '160');
    await pace.fill('220');
    await pace.press('Tab');
    assert.equal(await pace.inputValue(), '220');
    await toolbar.getByRole('button', { name: 'Mirror' }).click();
    const article = viewport.getByRole('article', { name: 'Markdown preview' });
    assert.equal(await article.evaluate((element) => getComputedStyle(element).scale), '-1 1');
    assert.equal(await toolbar.evaluate((element) => getComputedStyle(element).scale), 'none');

    await toolbar.getByRole('button', { name: 'Resume' }).click();
    await viewport.evaluate((element) => { element.scrollTop = element.scrollHeight - element.clientHeight - 2; });
    await toolbar.getByRole('status').getByText('End of note').waitFor();
    await toolbar.getByRole('button', { name: 'Restart' }).click();
    assert.ok(await viewport.evaluate((element) => element.scrollTop < element.clientHeight));
    await viewport.press('Escape');
    await toolbar.waitFor({ state: 'detached' });
    assert.equal(await article.evaluate((element) => getComputedStyle(element).scale), 'none');

    await restart();
    await run('Start auto-scroll');
    await toolbar.getByRole('button', { name: 'Pause' }).waitFor();
    assert.equal(await pace.inputValue(), '220');
    assert.equal(await toolbar.getByRole('button', { name: 'Mirror' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await article.evaluate((element) => getComputedStyle(element).scale), '-1 1');

    await toolbar.getByRole('button', { name: 'Mirror' }).click();
    await viewport.press('Equal');
    await restart();
    await run('Start auto-scroll');
    await toolbar.getByRole('button', { name: 'Pause' }).waitFor();
    assert.equal(await pace.inputValue(), '240');
    assert.equal(await toolbar.getByRole('button', { name: 'Mirror' }).getAttribute('aria-pressed'), 'false');
    await page.locator('button[data-tree-path="Short.md"]').click();
    await page.locator('[data-note-path="Short.md"]').waitFor();
    assert.equal(await page.locator('[data-lode-auto-scroll-reading]').count(), 0);
    await run('Start auto-scroll');
    const shortToolbar = page.getByRole('group', { name: 'Auto-scroll controls' });
    await shortToolbar.getByText('This note fits in the reading pane.').waitFor();
    assert.equal(await shortToolbar.getByRole('button', { name: 'Resume' }).isDisabled(), true);
    await page.locator('button[data-tree-path="Guide.epub"]').click();
    await page.locator('.lode-ebook-page').getByText('Start here.').waitFor();
    await shortToolbar.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Next chapter', exact: true }).click();
    await page.locator('.lode-ebook-page').getByText('Second chapter').waitFor();
  }));

test('mobile Reading can start paused and keep running while scrolling by touch', { timeout: 90_000 }, () =>
  withLode({ mobile: true, settings: { 'start-paused': true, 'pause-on-manual-scroll': false } }, async (page, { run, viewport }) => {
    await run('Start auto-scroll');
    const toolbar = viewport.getByRole('group', { name: 'Auto-scroll controls' });
    await toolbar.getByRole('button', { name: 'Resume' }).tap();
    await page.waitForFunction(() => document.querySelector('[data-lode-auto-scroll-reading]')?.scrollTop > 4);
    await viewport.dispatchEvent('touchmove');
    await toolbar.getByRole('button', { name: 'Pause' }).tap();
    await toolbar.getByRole('button', { name: 'Resume' }).waitFor();
    await toolbar.getByRole('button', { name: 'Mirror' }).tap();
    assert.equal(await toolbar.getByRole('button', { name: 'Mirror' }).getAttribute('aria-pressed'), 'true');
    await toolbar.getByRole('button', { name: 'Stop' }).tap();
    await toolbar.waitFor({ state: 'detached' });
  }));

test('withholding trusted access leaves Reading view and commands untouched', { timeout: 60_000 }, () =>
  withLode({ trusted: false }, async (page, { search }) => {
    const option = await search('Start auto-scroll');
    assert.equal(await option.count(), 0);
    assert.equal(await page.evaluate(() => window.autoScrollPlatform), undefined);
    assert.equal(await page.locator('[data-lode-auto-scroll-reading]').count(), 0);
  }));
