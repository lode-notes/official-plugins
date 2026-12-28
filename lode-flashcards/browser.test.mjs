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

test('installed flashcards preserve capture, tag review, and practice, and support time budgets and undo', { timeout: 120_000 }, async () => {
  const server = await createServer({ root: app, server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 }, locale: 'en-US' });
    page.setDefaultTimeout(12_000);
    const time = 1_800_000_000_000;
    await page.clock.setFixedTime(new Date(time));
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ manifest, webview, sha256 }) => {
      const root = 'C:/Flashcard fixture';
      const legacyId = 'a1111111-2222-3333-4444-555555555555';
      const noteKey = 'fixture.flashcard.note';
      const text = new TextEncoder();
      const dirs = new Set([root]);
      const source = localStorage.getItem(noteKey) ?? '# Study notes\n\nCapital of France? :: Paris\n\nEarth orbits the Sun.\n\n#revision\n';
      const files = new Map([
        [root + '/00 Study.md', text.encode(source)],
        [root + '/Legacy.md', text.encode('Old question :: Old answer <!-- lode-card:' + legacyId + ' -->\n\n#legacy\n')],
      ]);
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
      const settingsKey = 'lode.built-in-settings.v1.' + JSON.stringify([root, 'flashcards']);
      if (!localStorage.getItem(settingsKey)) {
        localStorage.setItem(settingsKey, JSON.stringify({ newLimit: 0, reviewLimit: 0, preset: 'relaxed' }));
      }
      localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
        project: root, id: manifest.id, fingerprint: sha256, permissions: manifest.permissions,
      }]));
      window.readNote = () => new TextDecoder().decode(files.get(root + '/00 Study.md'));
      window.seedProgress = () => new Promise((resolve, reject) => {
        const request = indexedDB.open('lode-flashcard-review', 2);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('reviews', { keyPath: ['project', 'id'] }).createIndex('project', 'project');
          request.result.createObjectStore('activity', { keyPath: ['project', 'day'] });
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction('reviews', 'readwrite');
          transaction.objectStore('reviews').put({
            project: JSON.stringify(root), id: legacyId, dueAt: Date.now() + 86_400_000, interval: 86_400_000, reviews: 3,
          });
          transaction.oncomplete = () => { db.close(); resolve(); };
          transaction.onabort = () => { db.close(); reject(transaction.error); };
        };
      });
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command, args = {}) {
          const { path, rid } = args;
          switch (command) {
            case 'select_project_folder':
            case 'plugin:dialog|open': return root;
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return dirs.has(path) || files.has(path);
            case 'plugin:fs|read_dir':
              return [...dirs, ...files.keys()].filter((file) => file.startsWith(path + '/') && !file.slice(path.length + 1).includes('/'))
                .map((file) => ({ name: file.slice(path.length + 1), ...metadata(file) }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
            case 'plugin:fs|read_file': return [...(files.get(path) ?? new Uint8Array())];
            case 'save_project_text': {
              const previous = new TextDecoder().decode(files.get(path));
              if (previous !== args.previous) return previous;
              files.set(path, text.encode(args.markdown));
              if (path === root + '/00 Study.md') localStorage.setItem(noteKey, args.markdown);
              return null;
            }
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
            case 'plugin:fs|rename': {
              const value = files.get(args.oldPath);
              files.set(args.newPath, value);
              files.delete(args.oldPath);
              if (args.newPath === root + '/00 Study.md') localStorage.setItem(noteKey, new TextDecoder().decode(value));
              return;
            }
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
                    window.flashcardActivation = 'ready';
                  } catch (error) {
                    window.flashcardActivation = String(error);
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
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });

    const openProject = async () => {
      const open = page.getByRole('button', { name: 'Open project', exact: true }).first();
      const home = page.locator('.cm-line').filter({ hasText: 'Study notes' });
      await open.or(home).first().waitFor({ timeout: 40_000 });
      if (!await home.count()) {
        await open.click();
        await page.getByRole('button', { name: 'Open folder…', exact: true }).click();
      }
      await page.waitForFunction(() => window.flashcardActivation, undefined, { timeout: 15_000 });
      assert.equal(await page.evaluate(() => window.flashcardActivation), 'ready');
    };
    await openProject();
    await page.evaluate(() => window.seedProgress());

    const run = async (name) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>' + name);
      await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) }).click();
    };
    const form = page.getByRole('dialog', { name: 'Create flashcard', exact: true });
    const review = page.getByRole('dialog', { name: 'Flashcard Review', exact: true });
    const line = (value) => page.locator('.cm-line').filter({ hasText: value });
    const waitForCards = (count) => page.waitForFunction((expected) =>
      [...window.readNote().matchAll(/<!-- lode-card:/gu)].length === expected, count);
    const close = (dialog) => dialog.getByRole('button', { name: 'Close dialog' }).click();
    const readProgress = () => page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('lode-flashcard-review', 2);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction(['reviews', 'activity']);
        const reviews = transaction.objectStore('reviews').getAll();
        const activity = transaction.objectStore('activity').getAll();
        transaction.oncomplete = () => { db.close(); resolve({ reviews: reviews.result, activity: activity.result }); };
        transaction.onabort = () => { db.close(); reject(transaction.error); };
      };
    }));
    const startPractice = review.getByRole('button', { name: 'Practice by tag', exact: true });
    const backToReview = review.getByRole('button', { name: 'Back to review', exact: true });
    const reveal = review.getByRole('button', { name: 'Reveal answer', exact: true });
    const finishPractice = review.getByRole('button', { name: 'Finish practice', exact: true });
    const undo = review.getByRole('button', { name: 'Undo last rating', exact: true });

    await run('Review flashcards · #legacy');
    await review.getByText('0 due · 1 card').waitFor();
    await review.getByText(/No cards are due. Next review/u).waitFor();
    const legacyProgress = await readProgress();
    await startPractice.click();
    assert.equal(await review.getByLabel('Practice tag').inputValue(), 'legacy');
    await review.getByRole('heading', { name: 'Old question' }).waitFor();
    await reveal.click();
    await review.getByText('Old answer', { exact: true }).waitFor();
    assert.equal(await review.getByRole('group', { name: 'Rate your recall' }).count(), 0);
    await finishPractice.click();
    await review.getByText('Practice complete.', { exact: true }).waitFor();
    await backToReview.click();
    await review.getByText('0 due · 1 card').waitFor();
    assert.deepEqual(await readProgress(), legacyProgress);
    await close(review);

    await run('Switch to Source');
    await line('Capital of France? :: Paris').click();
    await run('Turn line into flashcard');
    assert.equal(await form.getByLabel('Question', { exact: true }).inputValue(), 'Capital of France?');
    assert.equal(await form.getByLabel('Answer', { exact: true }).inputValue(), 'Paris');
    await form.getByRole('button', { name: 'Save flashcard' }).click();
    await waitForCards(1);

    const point = await line('Earth orbits the Sun.').evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const box = range.getBoundingClientRect();
      return { x: box.left + 5, y: box.top + box.height / 2 };
    });
    await page.mouse.click(point.x, point.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Turn line into flashcard' }).click();
    assert.equal(await form.getByLabel('Answer', { exact: true }).inputValue(), 'Earth orbits the Sun.');
    await form.getByLabel('Question', { exact: true }).fill('What does Earth orbit?');
    await form.getByLabel('Answer', { exact: true }).fill('The Sun');
    await form.getByRole('button', { name: 'Save flashcard' }).click();
    await waitForCards(2);

    await run('Review flashcards · #revision');
    assert.equal(await review.getByLabel('Review tag').inputValue(), 'revision');
    await review.getByText('2 due · 2 cards').waitFor();
    await review.getByRole('heading', { name: 'Capital of France?' }).waitFor();
    assert.equal(await review.getByText('Paris', { exact: true }).count(), 0);
    await review.getByRole('button', { name: 'Reveal answer' }).click();
    await review.getByRole('button', { name: /Again.*10 min/u }).click();
    await review.getByRole('heading', { name: 'What does Earth orbit?' }).waitFor();
    await undo.click();
    await review.getByText('Rating undone.', { exact: true }).waitFor();
    const undoneFirstRating = await readProgress();
    assert.deepEqual(undoneFirstRating.reviews, legacyProgress.reviews);
    assert.equal(undoneFirstRating.activity[0].fresh, 0);
    assert.equal(undoneFirstRating.activity[0].spentMs, 0);
    await review.getByRole('button', { name: /Again.*10 min/u }).click();
    await review.getByRole('heading', { name: 'What does Earth orbit?' }).waitFor();
    await review.getByRole('button', { name: 'Reveal answer' }).click();
    await review.getByRole('button', { name: /Easy.*5 d/u }).click();
    await review.getByText(/No cards are due/u).waitFor();

    await page.reload();
    await openProject();
    await run('Review flashcards · #revision');
    await review.getByText('0 due · 2 cards').waitFor();
    await close(review);
    await page.clock.setFixedTime(new Date(time + 10 * 60_000));
    await run('Review flashcards · #revision');
    await review.getByText('1 due · 2 cards').waitFor();
    await review.getByRole('button', { name: 'Open 00 Study' }).click();
    await review.waitFor({ state: 'hidden' });

    const saved = await page.evaluate(() => window.readNote());
    const id = /Capital of France\? :: Paris <!-- lode-card:([^ ]+) -->/u.exec(saved)[1];
    await run('Turn line into flashcard');
    const edit = page.getByRole('dialog', { name: 'Edit flashcard', exact: true });
    await edit.getByLabel('Answer', { exact: true }).fill('Paris, France');
    await edit.getByRole('button', { name: 'Save flashcard' }).click();
    await page.waitForFunction((id) => window.readNote().includes('Paris, France <!-- lode-card:' + id + ' -->'), id);
    await run('Review flashcards · #revision');
    await review.getByText('1 due · 2 cards').waitFor();
    await review.getByRole('button', { name: 'Reveal answer' }).click();
    await review.getByText('Paris, France', { exact: true }).waitFor();
    await review.getByRole('button', { name: /^Good/u }).click();
    await review.getByText('0 due · 2 cards').waitFor();
    await close(review);

    const official = page.getByRole('dialog', { name: 'Official plugins' });
    const settings = official.getByRole('article', { name: 'Flashcard Review' });
    const openSettings = async () => {
      await run('Manage plugins');
      await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Flashcard Review/ }).click();
      await settings.getByRole('button', { name: 'Settings for Flashcard Review' }).click();
    };
    const saveSettings = async () => {
      await settings.getByRole('button', { name: 'Save settings' }).click();
      await settings.getByText('Settings saved.', { exact: true }).waitFor();
      await close(official);
    };
    await openSettings();
    assert.equal(await settings.getByLabel('Daily time budget (minutes)', { exact: true }).inputValue(), '0');
    assert.equal(await settings.getByLabel('Review order').inputValue(), 'due');
    await settings.getByLabel('Show next-review intervals on rating buttons').uncheck();
    await settings.getByLabel('Daily review limit', { exact: true }).fill('1');
    await saveSettings();
    await page.clock.setFixedTime(new Date(time + 6 * 86_400_000));
    await run('Review flashcards · #revision');
    await review.getByText('1 due · 2 cards').waitFor();
    await review.getByRole('button', { name: 'Reveal answer' }).click();
    await review.getByRole('button', { name: 'Good', exact: true }).waitFor();
    await review.getByRole('button', { name: /^Good/u }).click();
    await review.getByText(/reached today’s limit/u).waitFor();

    const limitedProgress = await readProgress();
    await startPractice.click();
    await review.getByText('2 left to practice · 2 cards').waitFor();
    await review.getByRole('heading', { name: 'Capital of France?' }).waitFor();
    await reveal.click();
    await review.getByRole('button', { name: 'Next card', exact: true }).click();
    await review.getByRole('heading', { name: 'What does Earth orbit?' }).waitFor();
    await reveal.click();
    await finishPractice.click();
    await review.getByText('Practice complete.', { exact: true }).waitFor();
    await review.getByLabel('Practice tag').selectOption('legacy');
    await review.getByRole('heading', { name: 'Old question' }).waitFor();
    await review.getByLabel('Practice tag').selectOption('revision');
    await review.getByText('2 left to practice · 2 cards').waitFor();
    await backToReview.click();
    await review.getByText('0 due · 2 cards').waitFor();
    await review.getByText(/reached today’s limit/u).waitFor();
    assert.deepEqual(await readProgress(), limitedProgress);

    await close(review);
    await openSettings();
    await settings.getByLabel('Daily review limit', { exact: true }).fill('0');
    await settings.getByLabel('Daily time budget (minutes)', { exact: true }).fill('1');
    await saveSettings();
    await page.evaluate(() => {
      const now = performance.now.bind(performance);
      let offset = 0;
      performance.now = () => now() + offset;
      window.advanceVisibleTime = (ms) => { offset += ms; };
    });
    await run('Review flashcards · #revision');
    await review.getByText('1 due · 2 cards').waitFor();
    // Think for a minute before revealing; the budget is charged only when rating.
    await page.evaluate(() => window.advanceVisibleTime(60_000));
    await reveal.click();
    await review.getByRole('button', { name: /^Good/u }).click();
    await review.getByText(/reached today’s time budget/u).waitFor();
    await undo.click();
    await review.getByText('Rating undone.', { exact: true }).waitFor();
    assert.deepEqual(await readProgress(), limitedProgress);

    await page.evaluate(() => window.advanceVisibleTime(60_000));
    await review.getByRole('button', { name: /^Good/u }).click();
    await review.getByText(/reached today’s time budget/u).waitFor();
    await page.reload();
    await openProject();
    await run('Review flashcards · #legacy');
    await review.getByText(/reached today’s time budget/u).waitFor();
    assert.equal(await undo.count(), 0);
    const budgetProgress = await readProgress();
    await startPractice.click();
    await reveal.click();
    await finishPractice.click();
    await review.getByText('Practice complete.', { exact: true }).waitFor();
    assert.deepEqual(await readProgress(), budgetProgress);
    await close(review);
    await page.clock.setFixedTime(new Date(time + 7 * 86_400_000));
    await run('Review flashcards · #legacy');
    await review.getByText('1 due · 1 card').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
