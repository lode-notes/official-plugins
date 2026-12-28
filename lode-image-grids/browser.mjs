import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const appDir = process.env.LODE_APP_DIR;

test('Lode Images renders and edits grids and optimizes attachments from one package', { skip: !appDir, timeout: 90_000 }, async (t) => {
  const fromApp = (path) => import(pathToFileURL(resolve(appDir, `node_modules/${path}`)));
  const { chromium } = await fromApp('playwright-core/index.mjs');
  const { createServer } = await fromApp('vite/dist/node/index.js');
  const { version, id } = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url)));
  const { webview, manifest } = JSON.parse(await readFile(new URL(`./dist/${id}-${version}.lode-plugin`, import.meta.url)));
  process.chdir(appDir);
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    plugins: [{ name: 'image-grid-fixture', configureServer({ middlewares }) {
      middlewares.use('/image-grid-fixture', (_, response) => {
        response.setHeader('Content-Type', 'text/html');
        response.end('<!doctype html><title>Image grid fixture</title><script type="module" src="/@id/image-grid-fixture"></script><body></body>');
      });
    },
    resolveId(id) { if (id === 'image-grid-fixture') return id; },
    load(id) {
      if (id !== 'image-grid-fixture') return;
      return `
        import * as view from '@codemirror/view';
        import * as state from '@codemirror/state';
        import * as language from '@codemirror/language';
        export const pluginCodeMirror = { view, state, language };
        export { history, undo, isolateHistory } from '@codemirror/commands';
        export { livePreview, livePluginMarkdown, registerLiveMarkdownCleanup } from '/src/lib/live-editor.ts';
        export { markdownWithPluginSyntax } from '/src/lib/markdown-syntax.ts';
        export { renderMarkdown, renderMarkdownMarkup } from '/src/lib/markdown.ts';
        export { withMarkdownSyntax, withMarkdownSerializers } from '/src/lib/plugin-markdown.ts';
      `;
    } }],
  });
  let browser;
  try {
    await server.listen();
    const { port } = server.httpServer.address();
    t.diagnostic('Vite started');
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 900, height: 800 } });
    t.diagnostic('Browser started');
    page.setDefaultTimeout(10_000);
    await page.goto(`http://127.0.0.1:${port}/image-grid-fixture`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
    t.diagnostic('Fixture page loaded');
    const first = '![A & "north"](<images/a b.png> "title")';
    const second = '![South](images/s.png)';
    const third = '![East](images/e.png)';
    const source = `# Header\n\n${first}\n${second}\n${third}\n\nTail`;
    await page.evaluate(async ({ webview, manifest, source }) => {
      const { pluginCodeMirror, livePreview, livePluginMarkdown, registerLiveMarkdownCleanup, markdownWithPluginSyntax,
        renderMarkdown, renderMarkdownMarkup, withMarkdownSyntax, withMarkdownSerializers, history, undo, isolateHistory,
      } = await import('/@id/image-grid-fixture');
      const plugin = new Function(`${webview}\nreturn LodeWebviewPlugin;`)();
      const rules = manifest.markdownBlocks.map(({ id, ...rule }) => ({ name: `${manifest.id}/${id}`, ...rule }));
      const serializers = [];
      const menus = new Map();
      const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
      const png = await new Promise((resolve) => canvas.toBlob(resolve));
      const stamp = { path: 'images/sample.png', size: png.size, stamp: 'fixture' };
      const bytes = new Uint8Array(await png.arrayBuffer());
      const saved = [];
      const optimizerRoot = document.createElement('section');
      optimizerRoot.id = 'optimizer-fixture';
      const dialogLifetime = new AbortController();
      let readGranted = true;
      let writeAttachmentsGranted = true;
      let unmountOptimizer;
      let hook, command, view;
      let writeGranted = true;
      const { EditorView } = pluginCodeMirror.view;
      const { EditorState } = pluginCodeMirror.state;
      document.body.innerHTML = '<section data-lode-part="note-pane"><div data-lode-part="editor-pane"></div></section>';
      document.body.append(optimizerRoot);
      const dispose = plugin.activate({
        document, codeMirror: pluginCodeMirror,
        editor: { capture: (pane) => pane === 0 ? {
          path: 'sample.md', markdown: view.state.doc.toString(), ranges: view.state.selection.ranges,
          apply(changes) {
            if (!writeGranted) throw new Error('Editor write grant denied');
            view.dispatch({ changes, annotations: isolateHistory.of('full') });
            return true;
          },
        } : null },
        commands: { register(_, callback) { command = callback; } },
        addStyle(css) { document.head.append(Object.assign(document.createElement('style'), { textContent: css })); },
        markdown: {
          registerSerializer(id, serialize) { serializers.push({ kind: 'block', name: `${manifest.id}/${id}`, serialize }); },
          registerRenderHook(_, callback) { hook = callback; },
        },
        menus: { register(_, surface, items) {
          menus.set(surface, items);
          return () => menus.delete(surface);
        } },
        dialogs: { open({ mount }) {
          unmountOptimizer?.();
          unmountOptimizer = mount(optimizerRoot, { signal: dialogLifetime.signal, close: () => unmountOptimizer() });
        } },
        projectFiles: {
          stat() {
            if (!readGranted) throw new Error('Attachment read grant denied');
            return stamp;
          },
          read: () => bytes,
          importFile(folder, file) {
            if (!writeAttachmentsGranted) throw new Error('Attachment write grant denied');
            saved.push({ folder, name: file.name, type: file.type, size: file.size });
            return `${folder}/${file.name}`;
          },
          replace() { throw new Error('Converted files cannot replace the original'); },
        },
      });
      view = new EditorView({ parent: document.querySelector('[data-lode-part="editor-pane"]'),
        state: EditorState.create({ doc: source, extensions: [history(), markdownWithPluginSyntax(rules),
          livePluginMarkdown.of({ rules, serializers }), livePreview((root) => {
            if (!root.isConnected) return;
            registerLiveMarkdownCleanup(root, () => {
              const controller = new AbortController();
              const cleanup = hook(root, { signal: controller.signal, surface: 'live-preview', scope: 'widget', path: 'sample.md' });
              return () => { controller.abort(); cleanup?.(); };
            });
          }, () => {}, () => {}, () => true, () => {}, () => '')] }),
      });
      window.gridTest = {
        doc: () => view.state.doc.toString(),
        create(from, to) {
          view.dispatch({ selection: { anchor: from, head: to } });
          command.run({ pane: 0, path: 'sample.md' });
          view.dispatch({ selection: { anchor: 0 } });
        },
        undo: () => undo(view),
        grantWrite: (granted) => { writeGranted = granted; },
        reading: (text) => withMarkdownSyntax(rules, () => withMarkdownSerializers(serializers, () => renderMarkdown(text))),
        fallback: (text) => renderMarkdownMarkup(text),
      };
      window.optimizerTest = {
        open: (surface) => menus.get(surface)({ kind: 'attachment', path: stamp.path })[0].run(),
        grantRead: (granted) => { readGranted = granted; },
        grantWrite: (granted) => { writeAttachmentsGranted = granted; },
        saved: () => saved,
        dispose() {
          dialogLifetime.abort();
          unmountOptimizer();
          dispose();
          return menus.size;
        },
      };
    }, { webview, manifest, source });
    t.diagnostic('Grid editor initialized');
    await page.evaluate(([from, to]) => window.gridTest.create(from, to), [source.indexOf(first), source.indexOf(third) + third.length]);
    const doc = () => page.evaluate(() => window.gridTest.doc());
    const grid = page.locator('.lode-image-grid');
    const handles = grid.locator('button');
    await handles.nth(2).waitFor();
    t.diagnostic('Grid handles rendered');
    const original = await doc();
    assert.match(original, /::: lode-tools.image-grids\/grid/);
    const columns = (width) => grid.evaluate((element, width) => {
      element.style.width = `${width}px`;
      const sizes = getComputedStyle(element).gridTemplateColumns;
      element.style.width = '';
      return sizes.split(' ').filter((size) => parseFloat(size) > 0).length;
    }, width);
    assert.equal(await columns(600), 3);
    assert.equal(await columns(140), 1);

    await page.evaluate(() => window.gridTest.grantWrite(false));
    await handles.first().press('ArrowRight');
    assert.equal(await doc(), original);
    await page.evaluate(() => window.gridTest.grantWrite(true));
    const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
    const lastTile = grid.locator('.lode-image-grid-tile').last();
    await handles.first().dispatchEvent('dragstart', { dataTransfer });
    await lastTile.dispatchEvent('dragover', { dataTransfer });
    await lastTile.dispatchEvent('drop', { dataTransfer });
    await dataTransfer.dispose();
    const dragged = original.replace(`${first}\n\n${second}\n\n${third}`, `${second}\n\n${third}\n\n${first}`);
    assert.equal(await doc(), dragged);
    t.diagnostic('Drop updated Markdown');
    await handles.last().press('ArrowLeft');
    assert.equal(await doc(), dragged.replace(`${third}\n\n${first}`, `${first}\n\n${third}`));
    await page.evaluate(() => window.gridTest.undo());
    assert.equal(await doc(), dragged);

    const markup = await page.evaluate(([valid, invalid]) => ({
      reading: window.gridTest.reading(valid), fallback: window.gridTest.fallback(valid), invalid: window.gridTest.reading(invalid),
    }), [original, original.replace(second, 'Extra prose')]);
    assert.match(markup.reading, /lode-image-grid-tile/);
    assert.doesNotMatch(markup.reading, /<button/);
    assert.doesNotMatch(markup.fallback, /lode-image-grid-tile/);
    assert.doesNotMatch(markup.invalid, /lode-image-grid-tile/);

    const optimizer = page.locator('#optimizer-fixture');
    const status = optimizer.locator('[data-status]');
    await page.evaluate(() => {
      window.optimizerTest.grantRead(false);
      return window.optimizerTest.open('tab');
    });
    await status.filter({ hasText: 'Attachment read grant denied' }).waitFor();
    await page.evaluate(() => {
      window.optimizerTest.grantRead(true);
      window.optimizerTest.grantWrite(false);
      return window.optimizerTest.open('attachment');
    });
    await optimizer.getByLabel('Width (px)').fill('2');
    await optimizer.getByLabel('Format').selectOption('image/jpeg');
    await optimizer.getByRole('button', { name: 'Preview output' }).click();
    await status.filter({ hasText: /2 × 2/ }).waitFor();
    assert.equal(await optimizer.getByRole('button', { name: 'Replace original' }).isDisabled(), true);
    const save = optimizer.getByRole('button', { name: 'Save as copy' });
    await save.click();
    await status.filter({ hasText: 'Attachment write grant denied' }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.optimizerTest.saved()), []);
    await page.evaluate(() => window.optimizerTest.grantWrite(true));
    await save.click();
    await status.filter({ hasText: 'Saved images/sample-optimized.jpg.' }).waitFor();
    const [{ size, ...file }] = await page.evaluate(() => window.optimizerTest.saved());
    assert.deepEqual(file, { folder: 'images', name: 'sample-optimized.jpg', type: 'image/jpeg' });
    assert.ok(size > 0);
    assert.equal(await page.evaluate(() => window.optimizerTest.dispose()), 0);
  } catch (error) {
    t.diagnostic(String(error));
    throw error;
  } finally {
    await browser?.close();
    await server.close();
  }
});
