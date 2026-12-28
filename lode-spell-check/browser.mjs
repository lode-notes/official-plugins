import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const appDir = process.env.LODE_APP_DIR;

test('the packaged pronunciation prompt reviews Japanese, Mandarin, and Arabic in Lode’s editor', { skip: !appDir, timeout: 90_000 }, async () => {
  const fromApp = (path) => import(pathToFileURL(resolve(appDir, `node_modules/${path}`)));
  const { chromium } = await fromApp('playwright-core/index.mjs');
  const { createServer } = await fromApp('vite/dist/node/index.js');
  const { version, id } = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url)));
  const { webview } = JSON.parse(await readFile(new URL(`./dist/${id}-${version}.lode-plugin`, import.meta.url)));
  process.chdir(appDir);
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'pronunciation-fixture',
      configureServer({ middlewares }) {
        middlewares.use('/pronunciation-fixture', (_, response) => {
          response.setHeader('Content-Type', 'text/html');
          response.end('<!doctype html><title>Pronunciation fixture</title><body></body>');
        });
      },
      resolveId(id) { if (id === 'pronunciation-fixture') return id; },
      load(id) {
        if (id !== 'pronunciation-fixture') return;
        return `
          export { pluginCodeMirror } from '/src/components/Editor.svelte';
          export { markdownEditor, parseNoteMarkdown } from '/src/lib/markdown-syntax.ts';
          export { livePreview } from '/src/lib/live-editor.ts';
          export { history, undo } from '@codemirror/commands';
        `;
      },
    }],
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage();
    page.setDefaultTimeout(12_000);
    await page.goto(`${server.resolvedUrls.local[0]}pronunciation-fixture`);
    await page.evaluate(async (bundle) => {
      const { pluginCodeMirror, markdownEditor, parseNoteMarkdown, livePreview, history, undo } = await import('/@id/pronunciation-fixture');
      const plugin = new Function(`${bundle}\nreturn LodeWebviewPlugin;`)();
      const settings = {};
      const extensions = [];
      const slot = new pluginCodeMirror.state.Compartment();
      const lifetime = new AbortController();
      let onSettingsChange;
      let editor;
      plugin.activate({
        document, settings, signal: lifetime.signal,
        markdown: { parse: parseNoteMarkdown },
        onSettingsChange(listener) { onSettingsChange = listener; },
        settingsPages: { register() {} }, editor: { registerSuggestions() {} }, onDispose() {},
        addStyle(css) { document.head.append(Object.assign(document.createElement('style'), { textContent: css })); },
        async mishkal(text) {
          if (text !== 'قرأ الطالب الكتاب') throw new Error('Unexpected Mishkal input.');
          return 'قَرَأَ الطَّالِبُ الْكِتَابَ';
        },
        codeMirror: { ...pluginCodeMirror, register(extension) {
          extensions.push(extension);
          if (editor) editor.dispatch({ effects: slot.reconfigure(extension) });
          return () => editor.dispatch({ effects: slot.reconfigure([]) });
        } },
        dialogs: { open({ title, mount }) {
          return new Promise((resolve) => {
            const dialog = document.createElement('dialog');
            const signal = new AbortController();
            dialog.setAttribute('aria-label', title);
            document.body.append(dialog);
            dialog.showModal();
            mount(dialog, { signal: signal.signal, close(result) {
              signal.abort();
              dialog.remove();
              resolve(result);
            } });
          });
        } },
      });
      const noop = () => {};
      editor = new pluginCodeMirror.view.EditorView({
        parent: document.body,
        extensions: [markdownEditor, history(), livePreview(noop, noop, noop, noop, noop), slot.of(extensions)],
      });
      window.fixture = {
        doc: () => editor.state.doc.toString(),
        undo: () => undo(editor),
        paste(text) {
          const from = editor.state.doc.length;
          editor.dispatch({ changes: { from, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.paste' });
        },
        hidePrompts() {
          settings['pronunciation-prompts'] = false;
          onSettingsChange(settings);
        },
        enableArabic() {
          settings['arabic-pronunciation'] = true;
          onSettingsChange(settings);
        },
      };
      editor.focus();
    }, webview);
    const prompt = page.getByRole('button', { name: 'Suggest pronunciation' });
    const review = page.getByRole('dialog', { name: 'Review pronunciation' });
    await page.keyboard.insertText('食べる');
    await prompt.click();
    assert.equal(await review.getByLabel('食', { exact: true }).inputValue(), 'た');
    await review.getByRole('button', { name: 'Accept readings' }).click();
    assert.equal(await page.evaluate(() => fixture.doc()), '{食|た}べる');
    await page.evaluate(() => fixture.undo());
    assert.equal(await page.evaluate(() => fixture.doc()), '食べる');

    await page.evaluate(() => fixture.paste('\n重慶'));
    await prompt.click();
    assert.equal(await review.getByLabel('Reading language').inputValue(), 'Mandarin');
    assert.equal(await review.getByLabel('重慶', { exact: true }).inputValue(), 'chóng qìng');
    await review.getByRole('button', { name: 'Dismiss' }).click();
    await prompt.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => fixture.doc()), '食べる\n重慶');

    await page.evaluate(() => fixture.paste('\n漢字'));
    await prompt.click();
    await review.getByLabel('Reading language').selectOption('Japanese');
    const reading = review.getByLabel('漢字', { exact: true });
    await reading.fill('かんじ (kanji)');
    await review.getByRole('button', { name: 'Accept readings' }).click();
    assert.equal(await page.evaluate(() => fixture.doc()), '食べる\n重慶\n{漢字|かんじ (kanji)}');

    await page.evaluate(() => {
      fixture.enableArabic();
      fixture.paste('\nقرأ الطالب الكتاب');
    });
    await prompt.click();
    assert.equal(await review.getByLabel('Reading language').inputValue(), 'Arabic');
    assert.equal(await review.getByLabel('قرأ', { exact: true }).inputValue(), 'qaraʾa');
    await review.getByRole('button', { name: 'Accept readings' }).click();
    assert.match(await page.evaluate(() => fixture.doc()), /\{قرأ\|qaraʾa\} \{الطالب\|aṭṭālibu\} \{الكتاب\|alkitāba\}$/u);

    await page.evaluate(() => fixture.paste('\n你好'));
    await prompt.waitFor();
    await page.evaluate(() => fixture.hidePrompts());
    await prompt.waitFor({ state: 'detached' });
  } finally {
    await browser?.close();
    await server.close();
  }
});
