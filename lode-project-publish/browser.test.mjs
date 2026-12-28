import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
const checkout = pathToFileURL(process.env.LODE_CHECKOUT ?? fileURLToPath(new URL('../../Lode', import.meta.url))).href + '/';
const { chromium } = await import(new URL('node_modules/playwright-core/index.mjs', checkout).href);
const { createServer } = await import(new URL('node_modules/vite/dist/node/index.js', checkout).href);
const root = fileURLToPath(checkout);
const pluginRoot = fileURLToPath(new URL('./', import.meta.url));
const sourceUrl = '/@fs/' + fileURLToPath(new URL('./src/', import.meta.url)).replaceAll('\\', '/');

test('Project Publish exports offline search and refreshes a multilingual live preview with private notes excluded', { timeout: 60_000 }, async () => {
  const server = await createServer({
    root, appType: 'custom',
    optimizeDeps: { include: ['highlight.js/lib/common'] },
    server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null, ws: false,
      fs: { allow: [root, pluginRoot, fileURLToPath(new URL('../shared/', import.meta.url))] } },
  });
  const temporary = await mkdtemp(join(tmpdir(), 'lode-publish-'));
  let liveFiles = new Map();
  let browser;
  try {
    server.middlewares.use('/__publish-test', (_req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>Vault Publish fixture</title>');
    });
    server.middlewares.use('/__publish-live', (req, res) => {
      const path = req.url.split('?')[0].slice(1) || 'index.html';
      const bytes = liveFiles.get(path);
      if (!bytes) {
        if (liveFiles.size && path.startsWith('notes/')) res.writeHead(302, { Location: '/__publish-live/' });
        else res.writeHead(404);
        res.end();
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', path.endsWith('.html') ? 'text/html' : path.endsWith('.js') ? 'text/javascript'
        : path.endsWith('.css') ? 'text/css' : path.endsWith('.png') ? 'image/png' : 'text/plain');
      res.end(bytes);
    });
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER }
      : { channel: 'msedge' });
    const page = await browser.newPage();
    await page.exposeFunction('replacePublishPreview', (values) => {
      const bytes = Buffer.from(values);
      const end = bytes.indexOf(10);
      let offset = end + 1;
      liveFiles = new Map(JSON.parse(bytes.subarray(0, end)).map(([path, size]) => {
        const file = bytes.subarray(offset, offset + size);
        offset += size;
        return [path, file];
      }));
    });
    await page.exposeFunction('stopPublishPreview', () => { liveFiles.clear(); });
    await page.goto(new URL('/__publish-test', server.resolvedUrls.local[0]).href);
    const site = await page.evaluate(async (sourceUrl) => {
      const { buildSite } = await import(sourceUrl + 'site.ts');
      const { saveSite } = await import(sourceUrl + 'export.ts');
      const { browserPreview } = await import(sourceUrl + 'preview.ts');
      const { LinkResolver } = await import('/src/lib/paths.ts');
      const notes = new Map([
        ['Home.md', '---\npublish-translation: home\n---\n# Home\n\nThe `coast` and coastal routes are near the **Coast**. Visit the coast.\n\nA private term and an unselected term.\n\n[[Travel#Places#Coast|To the coast]] and [Block](Guide/Routes.md#^stop){green}.\n\n![[Travel#Coast]]\n\n![[Private]]\n\n![[Unselected]]\n\n![[cover.png|80x40]]\n\n[Unsafe](javascript:alert(1))\n\n[Styled]{red,bg:yellow,size:18,u,sc}'],
        ['Guide/Routes.md', '---\npublish-translation: routes\naliases: [Travel]\nglossary: true\nowner: Internal maintainer\nreview-interval: 30\nlast-reviewed: 2026-01-01\n---\n# Routes\n\n## Places\n\n### Coast\n\nA trail through the dunes. ^stop'],
        ['Other/Routes.md', '---\npublish-translation: other-routes\nglossary-links: false\nreview-interval: 1\nlast-reviewed: 2099-01-01\n---\n# Another Routes note\n\nThe coast is documented elsewhere.'],
        ['Private.md', '---\npublish: false\npublish-language: fr\npublish-translation: other-routes\nglossary: true\n---\n# Private term\n\nprivate-marker-317 ![[private.png]]'],
        ['Unselected.md', '---\nglossary: true\n---\n# Unselected term\n\nunselected-marker-493'],
      ]);
      const { officialExportAccess } = await import('/src/lib/plugin-export.ts');
      const translations = new Map([
        ['Accueil.md', '---\npublish-translation: home\npublish-language: fr\n---\n# Accueil\n\n[Itinéraires](Guide/Routes.md) · [Dunes](Guide/Routes.md#^stop) · [Autres chemins](Otros.md)'],
        ['Itinéraires.md', '---\npublish-translation: routes\npublish-language: fr\n---\n# Itinéraires\n\nLa côte.'],
        ['Otros.md', '---\npublish-translation: other-routes\npublish-language: es\n---\n# Otros caminos'],
      ]);
      const resolver = new LinkResolver([...notes.keys(), ...translations.keys(), 'cover.png', 'private.png'], [['Guide/Routes.md', ['Travel']]]);
      const { publish: host } = officialExportAccess({ name: 'Fixture' }, { resolver }, () => true, ['vault:read', 'attachments:read']);
      const source = {
        title: 'Field Notes <2026>',
        paths: [...notes.keys()].filter((path) => path !== 'Unselected.md'),
        host,
        includeImages: true,
        sidebar: [
          'Start <here>', '  Welcome | Home.md', '  Help online | https://example.com/help', 'Hidden | Private.md',
          '@ Guide/', 'Trail guide | Guide/Routes.md', 'Start page | Home.md', '@ Other/',
        ].join('\n'),
        redirects: 'notes/old-routes.html | Guide/Routes.md\nnotes/hidden.html | Private.md',
        readNote: async (path) => notes.get(path),
        signal: new AbortController().signal,
      };
      const disabled = await buildSite(source);
      if ([...disabled.files.values()].some((file) => file.includes('class="lode-glossary-link"'))) {
        throw new Error('Automatic glossary links must be opt-in');
      }
      const site = await buildSite({ ...source, automaticGlossaryLinks: true });
      const withoutBanners = await buildSite({ ...source, includeReviewBanners: false });
      if ([...withoutBanners.files.values()].some((file) => file.includes('class="review-banner"'))
        || withoutBanners.files.has('review-banner.js')) throw new Error('The export ignored the review banner setting');
      const routes = [...site.files.keys()].find((path) => /^notes\/routes-/.test(path) && site.files.get(path).includes('Trail guide'));
      await buildSite({ ...source, redirects: `${routes} | Home.md` }).then(
        () => { throw new Error('Expected a conflict with a published route'); },
        (error) => { if (!String(error).includes('already used')) throw error; },
      );
      const output = new Map();
      const folders = new Set(['/exports', '/exports/lode-site']);
      const handles = new Map();
      let fail = true;
      let nextHandle = 0;
      window.__TAURI_INTERNALS__ = {
        invoke: async (command, { path, paths, options, rid, data } = {}) => {
          switch (command) {
            case 'plugin:dialog|open': return '/exports';
            case 'plugin:path|join': return paths.join('/');
            case 'plugin:fs|exists': return folders.has(path) || output.has(path);
            case 'plugin:fs|mkdir':
              if (folders.has(path)) throw new Error('Folder already exists');
              folders.add(path);
              return;
            case 'plugin:fs|open':
              if (!options?.createNew || output.has(path)) throw new Error('Expected a fresh output file');
              output.set(path, []);
              handles.set(++nextHandle, path);
              return nextHandle;
            case 'plugin:fs|write':
              if (fail && handles.get(rid).endsWith('/site.css')) throw new Error('Simulated write failure');
              output.get(handles.get(rid)).push(...data);
              return data.length;
            case 'plugin:resources|close': handles.delete(rid); return;
            case 'plugin:fs|remove': output.delete(path); folders.delete(path); return;
            default: throw new Error(command);
          }
        },
      };
      const image = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+tm4EAAAAASUVORK5CYII='), (character) => character.charCodeAt(0));
      const api = { platform: 'desktop', projectPublish: host, projectFiles: { stat: async (path) => ({ path }), read: async () => image } };
      await saveSite(site, api, source.signal).then(
        () => { throw new Error('Expected the simulated write failure'); },
        (error) => { if (!String(error).includes('Simulated write failure')) throw error; },
      );
      if (output.size || folders.size !== 2 || handles.size) throw new Error('Incomplete export was left behind');
      fail = false;
      const index = await saveSite(site, api, source.signal);
      const withoutImages = await buildSite({ ...source, includeImages: false, paths: ['Home.md'] });
      const localized = { ...source, defaultLanguage: 'en', paths: [...source.paths, ...translations.keys()],
        readNote: async (path) => translations.get(path) ?? notes.get(path) };
      const multilingual = await buildSite(localized);
      const noSwitcher = await buildSite({ ...localized, showLanguageSwitcher: false });
      if ([...noSwitcher.files.values()].some((file) => file.includes('class="language-switcher"'))) {
        throw new Error('The export ignored the language switcher setting');
      }
      await saveSite(multilingual, api, source.signal);
      const mobilePath = await saveSite(multilingual, { ...api, platform: 'mobile', projectPublish: {
        ...host, async saveArchive(name, files, images) {
          if (name !== 'lode-site.zip' || !files.some(([path]) => path.startsWith('notes/fr--'))
            || images[0]?.[0] !== 'cover.png') throw new Error('Mobile archive is missing its localized pages or image');
          return name;
        },
      } }, source.signal);
      if (mobilePath !== 'lode-site.zip') throw new Error('Mobile export did not return the archive path');
      const sources = new Map([...notes, ...translations]);
      const controller = new AbortController();
      const drafts = new Map(sources);
      let listener;
      function sendIndex() {
        listener?.({ notes: [...sources.keys()].map((path) => ({ path })),
          documents: [...drafts].map(([path, source]) => ({ path, source })) });
      }
      const live = browserPreview({ ...api, signal: controller.signal,
        notes: { watchIndex(callback) { listener = callback; sendIndex(); return () => { listener = undefined; }; } },
        projectFiles: { ...api.projectFiles, read: async ({ path }) => sources.has(path) ? new TextEncoder().encode(sources.get(path)) : image },
        projectPublish: { ...host, livePreview: {
          replace: (snapshot) => window.replacePublishPreview([...new Uint8Array(snapshot)]),
          open: async () => {}, notify: () => {}, stop: window.stopPublishPreview,
        } },
      });
      window.livePublish = { start: () => live.start({ ...localized, includeBacklinks: false, automaticGlossaryLinks: true }), stop: () => controller.abort(),
        edit: (path, markdown) => { drafts.set(path, markdown); sendIndex(); } };
      return { index, notes: site.notes, excluded: site.excluded, warnings: site.warnings, images: [...site.images.keys()],
        withoutImages: withoutImages.images.size, files: [...output].filter(([path]) => path.startsWith('/exports/lode-site-2/'))
          .map(([path, bytes]) => [path.slice('/exports/lode-site-2/'.length), bytes]),
        multilingual: [...multilingual.files] };
    }, sourceUrl);
    assert.equal(site.index, '/exports/lode-site-2/index.html');
    assert.deepEqual(site.notes, ['Guide/Routes.md', 'Home.md', 'Other/Routes.md']);
    assert.deepEqual(site.excluded, ['Private.md']);
    assert.deepEqual(site.images, ['cover.png']);
    assert.equal(site.withoutImages, 0);
    const files = new Map(site.files.map(([name, bytes]) => [name, Buffer.from(bytes)]));
    assert.equal([...files.keys()].filter((name) => name.startsWith('notes/')).length, 4);
    assert.equal(files.has('notes/hidden.html'), false);
    assert.equal(site.warnings.length, 2);
    for (const [name, bytes] of files) {
      if (!name.startsWith('images/')) assert.doesNotMatch(bytes.toString(), /private-marker-317|unselected-marker-493|Internal maintainer|href="javascript:/i);
      const path = join(temporary, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    }

    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const exported = await browser.newPage();
    exported.on('pageerror', (error) => errors.push(error.message));
    await exported.goto(pathToFileURL(join(temporary, 'index.html')).href);
    const sidebar = exported.getByRole('navigation', { name: 'Sidebar' });
    await sidebar.getByText('Start <here>', { exact: true }).click();
    assert.deepEqual(await sidebar.getByRole('link').allTextContents(), ['Welcome', 'Help online']);
    assert.equal(await sidebar.getByRole('link', { name: 'Help online' }).getAttribute('href'), 'https://example.com/help');
    await exported.locator('#all-notes').getByRole('link', { name: 'Routes', exact: true }).last().click();
    await exported.getByRole('heading', { name: 'Another Routes note' }).waitFor();
    assert.equal(await exported.locator('.lode-glossary-link').count(), 0);
    assert.equal(await sidebar.count(), 0);
    await exported.locator('.review-banner').waitFor({ state: 'hidden' });
    await exported.clock.setFixedTime(new Date(2099, 0, 3, 12));
    await exported.reload();
    await exported.getByText('Review overdue. Due 2099-01-02.', { exact: true }).waitFor();
    await exported.goto(pathToFileURL(join(temporary, 'index.html')).href);
    const search = exported.getByRole('searchbox', { name: 'Search notes' });
    await search.fill('travel dunes', { timeout: 6_000 });
    const results = exported.locator('#search-results');
    await results.getByRole('link', { name: 'Routes', exact: true }).click();
    await exported.getByText('Review overdue. Due 2026-01-31.', { exact: true }).waitFor();
    assert.equal(await sidebar.getByRole('link', { name: 'Trail guide' }).getAttribute('aria-current'), 'page');
    assert.equal(await sidebar.getByText('Start <here>').count(), 0);
    await exported.getByRole('heading', { name: 'Linked from' }).waitFor();
    await exported.getByRole('link', { name: 'Home', exact: true }).click();
    assert.equal(await exported.getByText('A trail through the dunes.', { exact: true }).count(), 1);
    assert.deepEqual(await exported.locator('.lode-glossary-link').allTextContents(), ['Coast']);
    await exported.locator('.lode-glossary-link').click();
    assert.match(exported.url(), /#section-coast$/);
    await exported.goBack();
    await exported.locator('img[width="80"]').scrollIntoViewIfNeeded();
    await exported.waitForFunction(() => document.querySelector('img')?.naturalWidth > 0);
    await exported.getByRole('link', { name: 'To the coast' }).click();
    assert.match(exported.url(), /#section-coast$/);
    await exported.getByRole('link', { name: 'Home', exact: true }).click();
    const styled = exported.getByText('Styled', { exact: true });
    assert.deepEqual(await styled.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.color, style.fontSize, style.fontVariantCaps, getComputedStyle(element.closest('[class^="lode-text-style-"]')).backgroundColor];
    }), ['rgb(255, 0, 0)', '18px', 'small-caps', 'rgb(255, 255, 0)']);
    const block = exported.getByRole('link', { name: 'Block', exact: true });
    assert.equal(await block.locator('span').evaluate((element) => getComputedStyle(element).color), 'rgb(0, 128, 0)');
    await block.click();
    assert.match(decodeURIComponent(exported.url()), /#section-\^stop$/);
    const oldRoute = 'notes/old-routes.html?from=bookmark#section-coast';
    await exported.goto(pathToFileURL(join(temporary, 'notes', 'old-routes.html')).href + '?from=bookmark#section-coast');
    await exported.waitForURL(/\/notes\/routes-[a-z0-9]+\.html\?from=bookmark#section-coast$/);

    const offline = await browser.newPage({ javaScriptEnabled: false });
    for (const [name, content] of site.multilingual) {
      const path = join(temporary, 'localized', name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    }
    await offline.goto(pathToFileURL(join(temporary, 'localized', 'index.html')).href);
    await offline.getByRole('link', { name: 'Home', exact: true }).click();
    await offline.getByRole('navigation', { name: 'Languages' }).getByRole('link', { name: 'français' }).click();
    await offline.getByRole('heading', { name: 'Accueil' }).waitFor();

    await page.evaluate(() => window.livePublish.start());
    const preview = await browser.newPage();
    preview.on('pageerror', (error) => errors.push(error.message));
    await preview.goto(new URL('/__publish-live/', server.resolvedUrls.local[0]).href);
    await preview.goto(new URL('/__publish-live/' + oldRoute, server.resolvedUrls.local[0]).href);
    await preview.waitForURL(/\/notes\/en--routes-[a-z0-9]+\.html\?from=bookmark#section-coast$/);
    await preview.goto(new URL('/__publish-live/', server.resolvedUrls.local[0]).href);
    await preview.getByRole('link', { name: 'Home', exact: true }).click();
    const languages = preview.getByRole('navigation', { name: 'Languages' });
    await languages.getByRole('link', { name: 'français' }).click();
    assert.match(preview.url(), /\/notes\/fr--accueil-/);
    assert.equal(await preview.locator('html').getAttribute('lang'), 'fr');
    const article = preview.locator('article');
    assert.match(await article.getByRole('link', { name: 'Itinéraires' }).getAttribute('href'), /^\.\/fr--itin/);
    assert.match(await article.getByRole('link', { name: 'Dunes' }).getAttribute('href'), /^\.\/en--routes-.*#section-%5Estop$/);
    assert.match(await article.getByRole('link', { name: 'Autres chemins' }).getAttribute('href'), /^\.\/en--routes-/);
    await article.getByRole('link', { name: 'Autres chemins' }).click();
    await preview.getByRole('heading', { name: 'Another Routes note' }).waitFor();
    assert.equal(await languages.getByRole('link', { name: 'français' }).count(), 0);
    await preview.goBack();
    await languages.getByRole('link', { name: 'English' }).click();
    assert.deepEqual(await preview.locator('.lode-glossary-link').allTextContents(), ['Coast']);
    await preview.getByRole('link', { name: 'To the coast' }).click();
    await preview.getByText('Review overdue. Due 2026-01-31.', { exact: true }).waitFor();
    assert.equal(await preview.getByRole('heading', { name: 'Linked from' }).count(), 0);
    const route = preview.url();
    await page.evaluate(() => window.livePublish.edit('Guide/Routes.md', '# Routes\n\n## Coast\n\nThe path changed in the editor.'));
    await preview.getByText('The path changed in the editor.', { exact: true }).waitFor({ timeout: 8_000 });
    await preview.locator('.review-banner').waitFor({ state: 'hidden' });
    assert.equal(await preview.getByRole('heading', { name: 'Linked from' }).count(), 0);
    assert.equal(preview.url(), route);
    await page.evaluate(() => window.livePublish.edit('Guide/Routes.md', '---\npublish: false\n---\nNewly private marker'));
    await preview.getByRole('heading', { name: 'All notes' }).waitFor({ timeout: 8_000 });
    assert.equal([...liveFiles.values()].some((file) => /Newly private marker|A trail through the dunes\./.test(file.toString())), false);
    await page.evaluate(() => window.livePublish.stop());
    await preview.getByRole('heading', { name: 'Live preview stopped' }).waitFor({ timeout: 8_000 });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
    if (/^lode-publish-[a-z\d]+$/i.test(relative(tmpdir(), temporary))) await rm(temporary, { recursive: true, force: true });
  }
});
