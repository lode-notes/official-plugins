import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createServer } from 'vite';

const app = process.env.LODE_APP_DIR ? resolve(process.env.LODE_APP_DIR) : fileURLToPath(new URL('../../Lode/', import.meta.url));
const { chromium } = createRequire(resolve(app, 'package.json'))('playwright-core');
const entry = JSON.parse(readFileSync(new URL('./dist/catalog-entry.json', import.meta.url), 'utf8'));
const bundle = JSON.parse(readFileSync(new URL('./dist/' + entry.asset, import.meta.url), 'utf8'));

test('installed planner uses existing settings, updates task queries, and preserves recurring Markdown edits', { timeout: 90_000 }, async () => {
  const server = await createServer({ root: app, server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 }, locale: 'en-US' });
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ manifest, webview, sha256 }) => {
      const root = 'C:/Tasks fixture';
      const fence = String.fromCharCode(96).repeat(3);
      const text = new TextEncoder();
      const dirs = new Set([root]);
      const files = new Map(Object.entries({
        '00 Dashboard.md': '# Task dashboard\n\n' + fence + 'tasks\nnot done\nis not blocked\n' + fence + '\n',
        'Work.md': '# Work\n\n- [ ] Draft 🆔 draft\n- [ ] Review ⛔ draft 🔁 every week 📅 2026-12-15\n' +
          '- [ ] Editorial 🔁 every month 📅 2026-12-20\n',
      }).map(([path, source]) => [root + '/' + path, text.encode(source)]));
      const handles = new Map();
      let handle = 0;
      const metadata = (path) => ({
        size: files.get(path)?.length ?? 0,
        isFile: files.has(path), isDirectory: dirs.has(path), isSymlink: false, mtime: null,
      });
      const plugin = {
        manifest, sha256, official: true, blocked: false, settings: {}, previousVersion: null,
        repository: 'lode-notes/official-plugins', catalog: 'lode-notes/official-plugins',
      };
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.built-in-settings.v1.' + JSON.stringify([root, 'tasks']),
        JSON.stringify({ inbox: 'Planning/Tasks.md', view: 'calendar', weekStart: 0 }));
      localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
        project: root, id: manifest.id, fingerprint: sha256, permissions: manifest.permissions,
      }]));
      window.readNote = (name) => new TextDecoder().decode(files.get(root + '/' + name));
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command, args = {}) {
          const { path, rid } = args;
          switch (command) {
            case 'plugin:dialog|open': return root;
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return dirs.has(path) || files.has(path);
            case 'plugin:fs|read_dir':
              return [...dirs, ...files.keys()].filter((file) => file.startsWith(path + '/') && !file.slice(path.length + 1).includes('/'))
                .map((file) => ({ name: file.slice(path.length + 1), ...metadata(file) }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
            case 'plugin:fs|read_file': return [...(files.get(path) ?? new Uint8Array())];
            case 'plugin:fs|mkdir': dirs.add(path); return;
            case 'plugin:fs|open':
              if (args.options?.createNew && files.has(path)) throw new Error('Path exists');
              if (args.options?.write) files.set(path, new Uint8Array());
              handles.set(++handle, { path, offset: 0 });
              return handle;
            case 'plugin:fs|fstat': return metadata(handles.get(rid).path);
            case 'plugin:fs|read': {
              const file = handles.get(rid);
              const part = files.get(file.path).slice(file.offset, file.offset + args.len);
              file.offset += part.length;
              const response = new Uint8Array(part.length + 8);
              response.set(part);
              new DataView(response.buffer).setBigUint64(part.length, BigInt(part.length));
              return response;
            }
            case 'plugin:fs|write': {
              const file = handles.get(rid);
              files.set(file.path, Uint8Array.from([...files.get(file.path), ...args.data]));
              return args.data.length;
            }
            case 'plugin:fs|rename': files.set(args.newPath, files.get(args.oldPath)); files.delete(args.oldPath); return;
            case 'plugin:fs|remove': files.delete(path); return;
            case 'plugin:resources|close': handles.delete(rid); return;
            case 'community_settings': return { enabled: false, safeMode: false, officialRepository: plugin.repository };
            case 'community_plugins': return [structuredClone(plugin)];
            case 'community_catalog': return { plugins: [], stale: false };
            case 'community_activate_webview': {
              const load = new Function('lodeCodeMirror', webview + '\nreturn LodeWebviewPlugin;');
              window.dispatchEvent(new CustomEvent('lode:trusted-plugin:' + args.token, { detail: (modules) => ({
                activate(api) {
                  try {
                    load(modules).activate(api);
                    window.plannerActivation = 'ready';
                  } catch (error) {
                    window.plannerActivation = String(error);
                    throw error;
                  }
                },
              }) }));
              return;
            }
            default: return null;
          }
        },
      };
    }, { manifest: bundle.manifest, webview: bundle.webview, sha256: entry.sha256 });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'Open project', exact: true }).first().click();
    await page.getByRole('button', { name: 'Open folder…', exact: true }).click();
    await page.waitForFunction(() => window.plannerActivation, undefined, { timeout: 15_000 });
    assert.equal(await page.evaluate(() => window.plannerActivation), 'ready');

    const run = async (name) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>' + name);
      await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) }).click();
    };
    await run('Open task planner');
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning', exact: true });
    await planner.getByLabel('Task calendar month').waitFor();
    assert.equal(await planner.locator('.weekday').first().textContent(), 'Sun');
    await planner.getByRole('button', { name: 'Close dialog' }).click();

    await run('Create task');
    await planner.getByLabel('Task title', { exact: true }).fill('From the official planner');
    await planner.locator('form').getByRole('button', { name: 'Add task', exact: true }).click();
    await planner.getByText('Task added', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.readNote('Planning/Tasks.md')), /- \[ \] From the official planner/u);
    await planner.getByRole('button', { name: 'Close dialog' }).click();

    await run('Switch to Read');
    const query = page.getByRole('article', { name: 'Markdown preview' }).getByRole('region', { name: 'Task query' });
    const draft = query.getByRole('checkbox', { name: 'Complete Draft' });
    await draft.waitFor();
    assert.equal(await query.getByRole('checkbox', { name: 'Complete Review' }).count(), 0);
    await draft.click();
    await query.getByRole('checkbox', { name: 'Complete Review' }).waitFor();
    assert.match(await page.evaluate(() => window.readNote('Work.md')), /\[x\] Draft.*✅ \d{4}-\d{2}-\d{2}/u);

    await run('Switch to Live Preview');
    const live = page.locator('.cm-live-block').getByRole('region', { name: 'Task query' });
    await live.getByRole('checkbox', { name: 'Complete Review' }).click();
    await live.getByText('2026-12-22', { exact: true }).waitFor();
    const source = await page.evaluate(() => window.readNote('Work.md'));
    assert.match(source, /\[x\] Review.*✅.*\n- \[ \] Review.*📅 2026-12-22/u);
    await live.getByRole('button', { name: 'Open note for Review' }).click();
    await page.locator('[data-note-path="Work.md"] .cm-content').waitFor();
    const editorial = page.locator('.cm-line').filter({ hasText: 'Editorial' }).locator('.cm-live-task');
    await editorial.first().click();
    await page.waitForFunction(() => window.readNote('Work.md').includes('📅 2027-01-20'));

    await run('Manage plugins');
    const settings = page.getByRole('dialog', { name: 'Official plugins' });
    await settings.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Tasks and Planning/ }).click();
    await settings.getByRole('switch', { name: 'Enable Tasks and Planning for this project' }).uncheck();
    await settings.getByRole('button', { name: 'Close dialog' }).click();
    await editorial.last().click();
    await page.waitForFunction(() => window.readNote('Work.md').includes('- [x] Editorial 🔁 every month 📅 2027-01-20'));
    assert.doesNotMatch(await page.evaluate(() => window.readNote('Work.md')), /📅 2027-02-20/u);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
