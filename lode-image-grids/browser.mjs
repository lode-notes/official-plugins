import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const appDir = process.env.LODE_APP_DIR;

test('Lode Images grid editing, attachment editing, and image search', { skip: !appDir, timeout: 90_000 }, async (t) => {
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
        export { mount, unmount } from 'svelte';
        export { default as NoteAttachment } from '/src/components/NoteAttachment.svelte';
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
        mount, unmount, NoteAttachment,
      } = await import('/@id/image-grid-fixture');
      const plugin = new Function(`${webview}\nreturn LodeWebviewPlugin;`)();
      const rules = manifest.markdownBlocks.map(({ id, ...rule }) => ({ name: `${manifest.id}/${id}`, ...rule }));
      const serializers = [];
      const menus = new Map();
      const settings = {};
      const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
      const pixels = canvas.getContext('2d');
      pixels.fillStyle = '#0f0';
      pixels.fillRect(0, 0, 4, 4);
      pixels.fillStyle = '#f0f';
      pixels.fillRect(0, 0, 2, 2);
      const png = await new Promise((resolve) => canvas.toBlob(resolve));
      const stamp = { path: 'images/sample.png', size: png.size, stamp: 'fixture' };
      const bytes = new Uint8Array(await png.arrayBuffer());
      const saved = [];
      let replacement;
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
      const previewRoot = Object.assign(document.createElement('section'), { id: 'preview-fixture' });
      document.body.append(previewRoot, optimizerRoot);
      const dispose = plugin.activate({
         document, settings, codeMirror: pluginCodeMirror,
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
          replace(source, blob) {
            if (source !== stamp || blob.type !== 'image/png') throw new Error('Invalid replacement');
            replacement = blob;
          },
        },
      });
      const attachment = mount(NoteAttachment, {
        target: previewRoot,
        props: {
          path: stamp.path,
          vault: { image: async () => URL.createObjectURL(png) },
          imageActions: menus.get('attachment')({ kind: 'attachment', path: stamp.path }),
          onaction: ({ run }) => run(),
          oncopy: () => {},
          oncontextmenu: () => {},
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
        setDefaults: (format, quality, extra) => Object.assign(settings, { 'optimizer-format': format, 'optimizer-quality': quality, ...extra }),
        grantRead: (granted) => { readGranted = granted; },
        grantWrite: (granted) => { writeAttachmentsGranted = granted; },
        saved: () => saved,
        async replacementPixels() {
          const bitmap = await createImageBitmap(replacement);
          const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
          const context = canvas.getContext('2d');
          context.drawImage(bitmap, 0, 0);
          return { width: bitmap.width, height: bitmap.height, pixels: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data] };
        },
        dispose() {
          dialogLifetime.abort();
          unmountOptimizer();
          void unmount(attachment);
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
      window.optimizerTest.setDefaults('JPEG', '70%');
      return window.optimizerTest.open('attachment');
    });
    await status.filter({ hasText: 'Preview the output before saving.' }).waitFor();
    assert.equal(await optimizer.getByLabel('Format').inputValue(), 'image/jpeg');
    assert.equal(await optimizer.getByLabel('Quality').inputValue(), '70');
    await optimizer.getByLabel('Width (px)').fill('2');
    await optimizer.getByRole('button', { name: 'Preview output' }).click();
    await status.filter({ hasText: /2 × 2/ }).waitFor();
    assert.equal(await optimizer.getByRole('button', { name: 'Replace original' }).isDisabled(), true);
    const save = optimizer.getByRole('button', { name: 'Save as copy' });
    await save.click();
    await status.filter({ hasText: 'Attachment write grant denied' }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.optimizerTest.saved()), []);
    await page.evaluate(() => window.optimizerTest.grantWrite(true));
    await save.click();
    await status.filter({ hasText: 'Saved images/sample-edited.jpg.' }).waitFor();
    const [{ size, ...file }] = await page.evaluate(() => window.optimizerTest.saved());
    assert.deepEqual(file, { folder: 'images', name: 'sample-edited.jpg', type: 'image/jpeg' });
    assert.ok(size > 0);

    await page.evaluate(() => window.optimizerTest.setDefaults('PNG', '85%', { 'redaction-color': 'White', 'lock-aspect-ratio': false }));
    await page.locator('#preview-fixture').getByRole('button', { name: 'Edit image…' }).click();
    await status.filter({ hasText: 'Preview the output before saving.' }).waitFor();
    assert.equal(await optimizer.getByLabel('Keep aspect ratio').isChecked(), false);
    await optimizer.getByRole('button', { name: 'Rotate right' }).click();
    await optimizer.getByText('Enter selection coordinates (px)').click();
    for (const [label, value] of [['Left', '1'], ['Top', '0'], ['Selection width', '3'], ['Selection height', '2']]) {
      await optimizer.getByRole('spinbutton', { name: label, exact: true }).fill(value);
    }
    const preview = optimizer.getByRole('button', { name: 'Preview output' });
    assert.equal(await preview.isDisabled(), true);
    await optimizer.getByRole('button', { name: 'Crop selection' }).click();
    assert.equal(await optimizer.getByLabel('Width (px)').inputValue(), '3');
    assert.equal(await optimizer.getByLabel('Height (px)').inputValue(), '2');

    await page.addStyleTag({ content: '#optimizer-fixture [data-image-stage] { width: 150px !important; }' });
    const stage = optimizer.locator('[data-image-stage]');
    await stage.scrollIntoViewIfNeeded();
    const bounds = await stage.boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 3, bounds.y + 1);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width + 5, bounds.y + bounds.height + 5, { steps: 3 });
    await page.mouse.up();
    await optimizer.getByRole('button', { name: 'Redact selection' }).click();
    await preview.click();
    await status.filter({ hasText: /3 × 2/ }).waitFor();
    const replace = optimizer.getByRole('button', { name: 'Replace original' });
    assert.equal(await replace.isDisabled(), true);
    await optimizer.getByRole('checkbox', { name: 'Allow replacing the original' }).check();
    await replace.click();
    await status.filter({ hasText: 'Replaced images/sample.png.' }).waitFor();
    const result = await page.evaluate(() => window.optimizerTest.replacementPixels());
    const row = [0, 255, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255];
    assert.deepEqual(result, { width: 3, height: 2, pixels: [...row, ...row] });
    assert.equal(await page.evaluate(() => window.optimizerTest.dispose()), 0);

    await page.evaluate(async (webview) => {
      const search = new Function(`${webview}\nreturn ImageSearch;`)();
      const root = document.body.appendChild(document.createElement('section'));
      const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 20 });
      canvas.getContext('2d').fillRect(5, 5, 15, 10);
      const png = await new Promise((resolve) => canvas.toBlob(resolve));
      const bytes = new Uint8Array(await png.arrayBuffer());
      const path = 'photos/IMG_1234.png';
      const file = { path, size: bytes.length, stamp: 'image-search-fixture' };
      const controller = new AbortController();
      let mount, cleanup;
      const calls = { inference: 0, opened: null };
      const api = {
        document, platform: 'desktop', project: 'image-search-fixture', settings: {},
        projectFiles: {
          attachmentPaths: () => [path],
          stat: async () => file,
          read: async () => bytes,
        },
        imageSearch: {
          t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]),
          async recognize(image, prompt) {
            if (!image.startsWith('data:image/jpeg;base64,/9j/') || !prompt.includes('handwritten lines')) {
              throw new Error('Unexpected model input');
            }
            calls.inference++;
            return JSON.stringify({
              photos: [{ text: 'red bicycle, red bike', box: [125, 250, 500, 750] }],
              handwriting: [{ text: 'Meet at noon', box: [200, 400, 800, 600] }],
            });
          },
        },
        addStyle: (css) => { document.head.appendChild(document.createElement('style')).textContent = css; },
        workspace: {
          registerView: (_id, _title, callback) => { mount = callback; },
          openView: () => { cleanup = mount(root, { signal: controller.signal }); },
          openFile: async (path) => { calls.opened = path; },
        },
        commands: { register: (_id, command) => command.run({ pane: 0 }) },
      };
      search.activate({ ...api, imageSearch: undefined, commands: { register: () => { throw new Error('Missing grant'); } } });
      search.activate(api);
      window.imageSearchFixture = {
        calls,
        changeImage: () => { file.stamp += '-changed'; },
        stop: () => { controller.abort(); cleanup(); },
      };
    }, webview);
    const search = page.locator('.lode-image-search');
    const query = search.getByRole('searchbox', { name: 'Search indexed images' });
    await search.getByText('Indexed images: 0', { exact: true }).waitFor();
    await search.getByRole('button', { name: 'Update index' }).click();
    await search.getByText('Image index is up to date.').waitFor();
    await query.fill('red bike');
    await search.getByText('Matches: 1 · Indexed images: 1').waitFor();
    await search.getByRole('button', { name: 'photos/IMG_1234.png' }).click();
    const highlight = search.locator('.lode-image-search-preview span');
    await highlight.waitFor();
    assert.equal(await highlight.evaluate((node) => node.style.inset), '25% 50% 25% 12.5%');
    await query.fill('meet at noon');
    await search.getByText('Handwriting: Meet at noon').waitFor();
    await search.getByRole('button', { name: 'photos/IMG_1234.png' }).click();
    await search.getByRole('button', { name: 'Open original image' }).click();
    assert.equal(await page.evaluate(() => window.imageSearchFixture.calls.opened), 'photos/IMG_1234.png');
    await search.getByRole('button', { name: 'Update index' }).click();
    await page.waitForFunction(() => !document.querySelector('.lode-image-search button').disabled);
    assert.equal(await page.evaluate(() => window.imageSearchFixture.calls.inference), 1);
    await page.evaluate(() => window.imageSearchFixture.changeImage());
    await search.getByRole('button', { name: 'photos/IMG_1234.png' }).click();
    await search.getByText('The image is unavailable or changed. Update the index and try again.').waitFor();
    await search.getByRole('button', { name: 'Update index' }).click();
    await page.waitForFunction(() => !document.querySelector('.lode-image-search button').disabled);
    assert.equal(await page.evaluate(() => window.imageSearchFixture.calls.inference), 2);
    await search.getByRole('button', { name: 'Clear index' }).click();
    await search.getByText('Image search index cleared.').waitFor();
    assert.equal(await search.getByRole('button', { name: 'photos/IMG_1234.png' }).count(), 0);
    assert.equal(await highlight.count(), 0);
    await page.evaluate(() => window.imageSearchFixture.stop());
  } catch (error) {
    t.diagnostic(String(error));
    throw error;
  } finally {
    await browser?.close();
    await server.close();
  }
});
