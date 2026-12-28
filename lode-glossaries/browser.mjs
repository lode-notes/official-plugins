import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const checkout = process.env.LODE_CHECKOUT ? new URL('./', pathToFileURL(`${process.env.LODE_CHECKOUT}/`))
  : new URL('../../Lode/', import.meta.url);
const { chromium } = await import(new URL('node_modules/playwright-core/index.mjs', checkout));

test('the packaged Reading hook updates links and restores the original prose', async () => {
  const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
  const { webview } = JSON.parse(await readFile(new URL(`./dist/${manifest.id}-${manifest.version}.lode-plugin`, import.meta.url), 'utf8'));
  const browser = await chromium.launch(process.env.LODE_TEST_BROWSER
    ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
  try {
    const page = await browser.newPage();
    await page.setContent('<article><h2>Cache</h2><p><code>Cache</code> <a>Cache</a> Cached responses. A <em>CACHE</em> server and a cache.</p></article>');
    await page.addScriptTag({ content: webview });
    const states = await page.evaluate(() => {
      const root = document.querySelector('article');
      const original = root.innerHTML;
      const links = () => [...root.querySelectorAll('.lode-glossary-link')].map((link) => [link.textContent, link.dataset.target]);
      const states = [];
      const path = 'Home.md';
      let source = 'Some prose';
      let glossary = '---\nglossary: true\n---\n# Terms\n\n## Cache\n\nA stored copy.';
      let notify;
      let settingsChanged;
      const publishIndex = () => notify({ documents: [{ path, source }, { path: 'Reference/Web Terms.md', source: glossary }] });
      LodeWebviewPlugin.activate({
        document, settings: { 'reading-definitions': false, 'live-preview-definitions': false },
        addStyle() {},
        onSettingsChange(callback) { settingsChanged = (settings) => callback({
          'reading-definitions': false, 'live-preview-definitions': false, ...settings,
        }); },
        notes: { watchIndex(callback) { notify = callback; publishIndex(); return () => { notify = undefined; }; } },
        markdown: {
          registerInlineSerializer() {},
          registerRenderHook(surface, mount) {
            if (surface !== 'reading') throw new Error('Unexpected render hook');
            const cleanup = mount(root, { path, scope: 'note' });
            return () => cleanup();
          },
        },
      });
      states.push(links());
      settingsChanged({ 'automatic-glossary-links': true });
      states.push(links());
      source = '---\n"glossary-links": false # per-note override\n---\nSome prose';
      publishIndex();
      states.push(root.innerHTML === original);
      source = 'Some prose';
      glossary = '---\nglossary: true\n---\n## Cached responses\n\nA saved result.';
      publishIndex();
      states.push(links());
      settingsChanged({});
      states.push(root.innerHTML === original && notify === undefined);
      return states;
    });
    assert.deepEqual(states, [[], [['CACHE', '/Reference/Web%20Terms.md#cache']], true,
      [['Cached responses', '/Reference/Web%20Terms.md#cached-responses']], true]);
  } finally {
    await browser.close();
  }
});
