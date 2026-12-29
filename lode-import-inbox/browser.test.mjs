import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const app = process.env.LODE_APP_DIR ? resolve(process.env.LODE_APP_DIR) : fileURLToPath(new URL('../../Lode/', import.meta.url));
const requireApp = createRequire(resolve(app, 'package.json'));
const { chromium } = requireApp('playwright-core');
const listing = JSON.parse(readFileSync(new URL('./dist/catalog-entry.json', import.meta.url), 'utf8'));
const bundle = JSON.parse(readFileSync(new URL('./dist/' + listing.asset, import.meta.url), 'utf8'));

function samplePdf() {
  const stream = 'BT /F1 18 Tf 72 700 Td (Inbox PDF example) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
    '<< /Title (PDF fixture title) /Author (PDF fixture author) >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const at = pdf.length;
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(at).padStart(10, '0') + ' 00000 n \n';
  });
  const xref = pdf.length;
  pdf += 'xref\n0 7\n0000000000 65535 f \n' + offsets.join('') + 'trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(pdf);
}

test('browses external files and reviews and retries imports in the same plugin', { timeout: 120_000 }, async () => {
  const server = await createServer({ root: app, server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    await page.route('**/__inbox-fixture/**', (route) => {
      const name = route.request().url().split('/').pop();
      return route.fulfill({ path: requireApp.resolve('pdfjs-dist/legacy/build/' + name), contentType: 'text/javascript' });
    });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ manifest, webview, listing }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Import smoke';
      const external = 'C:/Scanner';
      const mount = { id: 'scanner', name: 'Scanner', access: 'read' };
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const data = new Map();
      const directories = new Set([root]);
      const opened = new Map();
      const unreadable = new Set();
      const failedMoves = new Set();
      let handle = 0;
      let polls = 0;
      let stamp = 0;
      let mountAllowed = false;
      const write = (path, bytes) => data.set(path, { bytes, modified: new Date(Date.UTC(2026, 0, 1) + ++stamp * 1000).toISOString() });
      write(root + '/Home.md', encoder.encode('# Home'));
      const metadata = (path) => {
        const file = data.get(path);
        if (!file && !directories.has(path)) throw new Error('Missing path ' + path);
        return { isFile: Boolean(file), isDirectory: !file, isSymlink: false, size: file?.bytes.length ?? 0,
          mtime: file?.modified ?? '2026-01-01T00:00:00Z', birthtime: '2026-01-01T00:00:00Z' };
      };
      window.fixture = {
        read: (name) => data.has(root + '/' + name) ? decoder.decode(data.get(root + '/' + name).bytes) : null,
        bytes: (name) => [...data.get(root + '/' + name).bytes],
        names: () => [...data.keys()].map((key) => key.slice(root.length + 1)),
        write: (name, source) => write(root + '/' + name, encoder.encode(source)),
        failOnce: (name) => unreadable.add(root + '/' + name),
        failMoveOnce: (name) => failedMoves.add(root + '/' + name),
        polls: () => polls,
        writeExternal: (name, source) => write(external + '/' + name, encoder.encode(source)),
        removeExternal: (name) => data.delete(external + '/' + name),
        readExternal: (name) => decoder.decode(data.get(external + '/' + name).bytes),
        allowMount: (allow) => { mountAllowed = allow; },
      };
      const externalInfo = (name) => {
        const file = metadata(external + '/' + name);
        return { path: name, size: file.size, stamp: file.mtime + ':' + file.size, modified: Date.parse(file.mtime) };
      };
      const installedKey = 'fixture.workflow.installed';
      const plugin = {
        manifest, sha256: listing.sha256, official: true, blocked: false,
        settings: { 'email-routes': 'invoice => Finance/Email; inv => Other', 'email-attachments': false }, previousVersion: null,
        catalog: listing.repository, repository: listing.repository,
      };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        convertFileSrc: (name) => location.origin + '/__inbox-fixture/' + name,
        invoke: async (command, args = {}) => {
          const { path, rid } = args;
          switch (command) {
            case 'prepare_pdf_engine': return (await fetch('/__inbox-fixture/pdf.worker.min.mjs')).arrayBuffer();
            case 'select_project_folder': return root;
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return directories.has(path) || data.has(path);
            case 'plugin:fs|mkdir': directories.add(path); return;
            case 'plugin:fs|read_dir':
              if (path === root + '/Drop') polls++;
              return [...directories, ...data.keys()].filter((key) => key.startsWith(path + '/'))
                .map((key) => ({ name: key.slice(path.length + 1), ...metadata(key) }))
                .filter(({ name }) => !name.includes('/'));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
            case 'plugin:fs|fstat': return metadata(opened.get(rid).path);
            case 'plugin:fs|read_file': return [...data.get(path).bytes];
            case 'plugin:fs|open':
              if (unreadable.delete(path)) throw new Error('Temporarily unavailable');
              if (args.options?.createNew) {
                if (data.has(path)) throw new Error('File exists');
                write(path, new Uint8Array());
              }
              metadata(path);
              opened.set(++handle, { path, at: 0 });
              return handle;
            case 'plugin:fs|read': {
              const file = opened.get(rid);
              const bytes = data.get(file.path).bytes.slice(file.at, file.at + args.len);
              file.at += bytes.length;
              const count = new Uint8Array(8);
              new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
              return [...bytes, ...count];
            }
            case 'plugin:fs|write': {
              const file = opened.get(rid);
              const prior = data.get(file.path).bytes;
              const bytes = new Uint8Array(prior.length + args.data.length);
              bytes.set(prior);
              bytes.set(args.data, prior.length);
              write(file.path, bytes);
              return args.data.length;
            }
            case 'plugin:resources|close': opened.delete(rid); return;
            case 'plugin:fs|remove': data.delete(path); return;
            case 'move_project_file':
              if (failedMoves.delete(args.destination)) throw new Error('Temporarily unable to save this file.');
              if (data.has(args.destination)) throw new Error('File exists');
              data.set(args.destination, data.get(args.source));
              data.delete(args.source);
              return;
            case 'save_project_text':
              write(path, encoder.encode(args.markdown));
              return null;
            case 'community_settings': return { enabled: true, safeMode: false, officialRepository: listing.repository };
            case 'community_plugins': return localStorage.getItem(installedKey) ? [plugin] : [];
            case 'community_catalog': return { plugins: [listing], stale: false };
            case 'community_mount': {
              const action = args.action;
              if (action.type === 'stop') return;
              if (action.type === 'request') {
                if (action.write) throw new Error('Expected read-only access.');
                return mountAllowed ? mount : null;
              }
              if (action.type === 'grants') return mountAllowed ? [mount] : [];
              if (!mountAllowed || action.id !== mount.id) throw new Error('This mount grant is unavailable.');
              if (action.type === 'entries') {
                return [...data.keys()].filter((key) => key.startsWith(external + '/'))
                  .map((key) => ({ name: key.slice(external.length + 1), kind: 'file' }));
              }
              if (action.type === 'files') {
                const names = [...data.keys()].filter((key) => key.startsWith(external + '/')).sort()
                  .map((key) => key.slice(external.length + 1)).filter((name) => !name.includes('/'));
                // Use one entry per page to exercise pagination without a large fixture.
                return { files: names.slice(action.offset, action.offset + 1).map(externalInfo),
                  nextOffset: action.offset + 1 < names.length ? action.offset + 1 : null };
              }
              if (action.type === 'stat') return externalInfo(action.path);
              if (action.type === 'read') return btoa(String.fromCharCode(...data.get(external + '/' + action.path).bytes));
              throw new Error('Unexpected mount operation: ' + action.type);
            }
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
    }, { manifest: bundle.manifest, webview: bundle.webview, listing });
    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
    await page.getByRole('button', { name: 'Open project', exact: true }).click({ timeout: 40_000 });
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    await page.locator('.cm-content').filter({ hasText: 'Home' }).first().waitFor();
    const inbox = page.getByRole('dialog', { name: 'Import Inbox' });
    await run('Manage plugins');
    const official = page.getByRole('dialog', { name: 'Official plugins' });
    const settings = official.getByRole('article', { name: 'Import & Capture' });
    await official.getByLabel('Search official plugins').fill('Import & Capture');
    await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Import & Capture/ }).click();
    await settings.getByRole('button', { name: 'Install', exact: true }).click();
    await page.getByRole('button', { name: 'Enable and trust', exact: true }).click();
    await settings.getByRole('button', { name: 'Settings for Import & Capture' }).click();
    await settings.getByLabel('Watched folder').fill('Drop');
    await settings.getByRole('button', { name: 'Watch folder', exact: true }).click();
    await settings.getByRole('button', { name: 'Pause watching', exact: true }).click();
    await settings.getByRole('button', { name: 'Add rule' }).click();
    await settings.getByLabel('Rule name').fill('Web clips');
    await settings.getByLabel('File type').selectOption('html');
    await settings.getByLabel('Filename starts with').fill('web-');
    await settings.getByLabel('Destination folder', { exact: true }).fill('Clippings');
    await settings.getByRole('button', { name: 'Save rule' }).click();
    await settings.getByLabel('Prepare matching files automatically').check();
    await settings.getByLabel('Default queue filter').selectOption('unfinished');
    await settings.getByLabel('Queue order').selectOption('newest');
    await settings.getByRole('button', { name: 'Save queue preferences' }).click();
    await settings.getByText('Queue preferences saved.', { exact: true }).waitFor();
    await settings.getByRole('button', { name: 'Resume watching', exact: true }).click();
    await official.getByRole('button', { name: 'Close dialog' }).click();

    const photo = async (width, height, color) => Buffer.from(await page.evaluate(([w, h, fill]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const context = canvas.getContext('2d');
      context.fillStyle = fill;
      context.fillRect(0, 0, w, h);
      return canvas.toDataURL().split(',')[1];
    }, [width, height, color]), 'base64');
    const portrait = { name: 'receipt.png', mimeType: 'image/png', buffer: await photo(160, 280, 'tan') };
    const landscape = { name: 'whiteboard.png', mimeType: 'image/png', buffer: await photo(320, 180, 'blue') };
    await run('Scan into current note');
    const scanner = page.getByRole('dialog', { name: 'Scan into current note' });
    const photos = scanner.locator('input[type=file]');
    await photos.setInputFiles([portrait, landscape]);
    await scanner.getByLabel('Page', { exact: true }).selectOption({ label: '2 / 2' });
    await scanner.getByRole('button', { name: 'Move earlier' }).click();
    await scanner.getByRole('button', { name: 'Crop corner 1' }).press('Shift+ArrowRight');
    await scanner.getByRole('button', { name: 'Rotate clockwise' }).click();
    await scanner.getByLabel('Cleanup').selectOption('High contrast');
    await scanner.getByRole('button', { name: 'Preview cleaned page' }).click();
    await scanner.getByAltText('Cleaned scan preview').waitFor();
    await scanner.getByRole('button', { name: 'Attach PDF to note' }).click();
    await scanner.waitFor({ state: 'hidden' });
    const pdf = await PDFDocument.load(Uint8Array.from(await page.evaluate(() => window.fixture.bytes('Scan.pdf'))));
    assert.equal(pdf.getPageCount(), 2);
    const rotatedRatio = pdf.getPage(0).getHeight() / pdf.getPage(0).getWidth();
    assert.ok(rotatedRatio > 1.7 && rotatedRatio < 1.76, `Unexpected first-page aspect ratio: ${rotatedRatio}`);
    assert.ok(pdf.getPage(1).getHeight() / pdf.getPage(1).getWidth() > 1.7);

    await run('Scan into current note');
    await scanner.getByLabel('Capture type').selectOption({ label: 'Business card' });
    await photos.setInputFiles(landscape);
    await scanner.getByLabel('Full name').fill('Casey Example');
    await scanner.getByLabel('Email').fill('casey@example.org');
    await page.evaluate(() => window.fixture.failMoveOnce('Contact - Casey Example.md'));
    await scanner.getByRole('button', { name: 'Create contact note' }).click();
    await scanner.getByRole('alert').getByText(/Saved Business card\.jpg/u).waitFor();
    await scanner.getByRole('button', { name: 'Retry save' }).click();
    await scanner.waitFor({ state: 'hidden' });
    const card = await page.evaluate(() => window.fixture.read('Contact - Casey Example.md'));
    assert.match(card, /type: contact[\s\S]*email: casey@example\.org[\s\S]*!\[Business card\]\(Business%20card\.jpg\)/u);
    await page.waitForFunction(() => window.fixture.read('Home.md').includes('Contact%20-%20Casey%20Example.md'));
    assert.match(await page.evaluate(() => window.fixture.read('Home.md')), /\[Scanned document\]\(Scan\.pdf\)/u);
    assert.deepEqual(await page.evaluate(() => window.fixture.names().filter((name) => name.startsWith('Business card'))), ['Business card.jpg']);

    await run('Import email from file');
    const email = page.getByRole('dialog', { name: 'Import email from file' });
    const emailPicker = email.getByLabel('Choose email file');
    await emailPicker.setInputFiles({ name: 'invalid.eml', mimeType: 'message/rfc822', buffer: Buffer.from('Not an email') });
    await email.getByRole('alert').getByText(/recognizable email headers/u).waitFor();
    const message = [
      'From: Casey <casey@example.org>', 'Subject: =?UTF-8?Q?Invoice_Caf=C3=A9?=',
      'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="parts"', '',
      '--parts', 'Content-Type: text/html; charset=UTF-8', '',
      '<p>Invoice copy</p><img src="https://example.org/tracker"><script>shouldNotAppear()</script>',
      '--parts', 'Content-Type: application/octet-stream', 'Content-Disposition: attachment; filename="receipt.bin"',
      'Content-Transfer-Encoding: base64', '', 'AAEC/w==',
      '--parts', 'Content-Type: application/octet-stream', 'Content-Disposition: attachment; filename="details.bin"',
      'Content-Transfer-Encoding: base64', '', 'AwQF', '--parts--', '',
    ].join('\r\n');
    const remoteRequests = [];
    const trackEmailRequest = (request) => { if (request.url().includes('example.org/tracker')) remoteRequests.push(request.url()); };
    page.on('request', trackEmailRequest);
    await emailPicker.setInputFiles({ name: 'source.eml', mimeType: 'message/rfc822', buffer: Buffer.from(message) });
    assert.equal(await email.getByLabel('Note title').inputValue(), 'Invoice Café');
    assert.equal(await email.getByLabel('Destination folder').inputValue(), 'Finance/Email');
    assert.match(await email.getByLabel('Email body').inputValue(), /Invoice copy/u);
    assert.doesNotMatch(await email.getByLabel('Email body').inputValue(), /shouldNotAppear/u);
    assert.equal(await email.getByLabel('Include attachments').isChecked(), false);
    assert.equal(await page.evaluate(() => window.fixture.names().some((name) => name.startsWith('Finance/'))), false);
    await email.getByLabel('Include attachments').check();
    await page.evaluate(() => window.fixture.failMoveOnce('Finance/Email/details.bin'));
    await email.getByRole('button', { name: 'Save email note' }).click();
    await email.getByRole('alert').getByText(/unable to save this file/u).waitFor();
    await email.getByRole('button', { name: 'Retry save' }).click();
    await email.waitFor({ state: 'hidden' });
    const emailNote = await page.evaluate(() => window.fixture.read('Finance/Email/Invoice Café.md'));
    assert.match(emailNote, /subject: Invoice Café[\s\S]*from: Casey <casey@example\.org>[\s\S]*Invoice copy[\s\S]*\(receipt\.bin\)[\s\S]*\(details\.bin\)/u);
    assert.deepEqual(await page.evaluate(() => window.fixture.bytes('Finance/Email/receipt.bin')), [0, 1, 2, 255]);
    assert.deepEqual(await page.evaluate(() => window.fixture.names().filter((name) => name.startsWith('Finance/')).sort()),
      ['Finance/Email/Invoice Café.md', 'Finance/Email/details.bin', 'Finance/Email/receipt.bin']);
    assert.deepEqual(remoteRequests, []);
    page.off('request', trackEmailRequest);

    await run('Browse folder beside editor');
    const looseFiles = page.getByRole('region', { name: 'Loose Files' });
    await page.evaluate(() => {
      window.fixture.allowMount(true);
      window.fixture.writeExternal('reference.txt', 'External reference');
    });
    await looseFiles.getByRole('button', { name: /Choose folder/u }).click();
    await looseFiles.getByRole('button', { name: 'Open reference.txt' }).click();
    await looseFiles.getByText('External reference', { exact: true }).waitFor();
    await page.evaluate(() => {
      window.fixture.removeExternal('reference.txt');
      window.fixture.allowMount(false);
    });
    const html = '<title>Original title</title><meta name="author" content="A. Author"><h1>Article</h1><p>Hello <strong>Cafe\u0301&nbsp;menu</strong>.</p>';
    await page.evaluate((source) => {
      window.fixture.write('Drop/web-page.html', source);
      window.fixture.write('Drop/retry.txt', 'Try again');
      window.fixture.failOnce('Drop/retry.txt');
      window.fixture.write('Drop/Draft.part', 'unfinished copy');
    }, html);
    const polls = await page.evaluate(() => window.fixture.polls());
    await page.waitForFunction((before) => window.fixture.polls() >= before + 2, polls);
    await run('Open Import Inbox');
    const queue = inbox.getByRole('navigation', { name: 'Import queue' });
    const filter = queue.getByLabel('Queue filter');
    const details = inbox.getByRole('region', { name: 'Selected import' });
    assert.equal(await filter.inputValue(), 'unfinished');
    await queue.getByRole('button', { name: 'retry.txt Failed' }).waitFor();
    assert.match(await queue.getByRole('button').first().textContent(), /retry\.txt/u);
    await filter.selectOption({ label: 'Needs review' });
    await queue.getByRole('button', { name: 'web-page.html Needs review', pressed: true }).waitFor();
    assert.equal(await queue.getByRole('button', { name: /^retry\.txt/u }).count(), 0);
    assert.equal(await inbox.getByLabel('Destination folder').inputValue(), 'Clippings');
    assert.match(await inbox.getByLabel('Review Markdown').inputValue(), /Hello \*\*Café menu\*\*\./u);
    await inbox.getByText('Extracted metadata', { exact: true }).click();
    assert.equal(await inbox.getByLabel('Document title').inputValue(), 'Original title');
    assert.equal(await inbox.getByLabel('Author', { exact: true }).inputValue(), 'A. Author');
    await inbox.getByLabel('Document title').fill('Reviewed title');
    await inbox.getByLabel('Destination folder').fill('Reviewed/Clips');
    await inbox.getByLabel('Note name').fill('Saved article');
    assert.equal(await page.evaluate(() => window.fixture.read('Reviewed/Clips/Saved article.md')), null);
    await inbox.getByRole('button', { name: 'Import as note' }).click();
    await queue.getByText('No files need review.', { exact: true }).waitFor();
    assert.equal(await details.count(), 0);
    const saved = await page.evaluate(() => window.fixture.read('Reviewed/Clips/Saved article.md'));
    assert.match(saved, /import_title: Reviewed title/u);
    assert.match(saved, /lode_import_fingerprint: [\da-f]{64}/u);
    assert.match(saved, /\.\.\/\.\.\/Drop\/web-page\.html/u);
    await filter.selectOption('unfinished');
    assert.equal(await queue.getByRole('button', { name: /^web-page\.html/u }).count(), 0);
    await filter.selectOption({ label: 'Failed' });
    await queue.getByRole('button', { name: 'retry.txt Failed', pressed: true }).waitFor();
    assert.equal(await queue.getByRole('button', { name: /^web-page\.html/u }).count(), 0);
    await inbox.getByText('Temporarily unavailable', { exact: false }).waitFor();
    await inbox.getByRole('button', { name: 'Retry this file' }).click();
    await queue.getByText('No failed files.', { exact: true }).waitFor();
    await filter.selectOption({ label: 'Needs review' });
    await queue.getByRole('button', { name: 'retry.txt Needs review', pressed: true }).waitFor();
    assert.equal(await inbox.getByLabel('Review Markdown').inputValue(), 'Try again');
    await filter.selectOption({ label: 'All files' });
    await queue.getByRole('button', { name: 'web-page.html Imported' }).click();
    await inbox.getByRole('button', { name: 'Open imported note' }).waitFor();
    assert.equal(await queue.getByText('Draft.part').count(), 0);
    await inbox.locator('input[type=file]').setInputFiles({ name: 'staged.txt', mimeType: 'text/plain', buffer: Buffer.from('From file picker') });
    await queue.getByRole('button', { name: /^staged\.txt/u }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.read('Drop/staged.txt')), 'From file picker');
    await inbox.locator('input[type=file]').setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer: samplePdf() });
    await queue.getByRole('button', { name: /^guide\.pdf/u }).waitFor();
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await queue.getByRole('button', { name: 'guide.pdf Needs review' }).click();
    assert.match(await inbox.getByLabel('Review Markdown').inputValue(), /Inbox PDF example/u);
    await inbox.getByText('Extracted metadata', { exact: true }).click();
    assert.equal(await inbox.getByLabel('Document title').inputValue(), 'PDF fixture title');
    await inbox.getByRole('button', { name: 'Close dialog' }).click();
    await run('Open Import Inbox');
    assert.equal(await inbox.getByLabel('Watched folder').inputValue(), 'Drop');
    await inbox.getByRole('button', { name: 'Conversion rules' }).click();
    await inbox.getByText('Web clips', { exact: true }).waitFor();
    await page.evaluate((source) => window.fixture.write('Drop/web-copy.html', source), html);
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await filter.selectOption('all');
    await queue.getByRole('button', { name: 'web-copy.html Duplicate' }).click();
    await inbox.getByRole('button', { name: 'Open imported note' }).click();
    await page.getByRole('button', { name: 'Saved article', exact: true }).first().waitFor();
    assert.equal(await page.evaluate(() => window.fixture.read('Drop/web-page.html')), html);

    await run('Open Import Inbox');
    const watchExternal = inbox.getByRole('button', { name: 'Watch external folder…' });
    assert.equal(await filter.inputValue(), 'unfinished');
    await filter.selectOption('all');
    await watchExternal.click();
    await watchExternal.waitFor();
    assert.equal(await inbox.getByLabel('Watched folder').inputValue(), 'Drop');
    await inbox.getByRole('button', { name: 'Pause watching' }).click();
    await page.evaluate((source) => {
      window.fixture.allowMount(true);
      window.fixture.writeExternal('receipt.md', '# Receipt\n\nOriginal');
      window.fixture.writeExternal('web-export.html', source);
    }, html);
    await watchExternal.click();
    await queue.getByRole('button', { name: 'receipt.md Waiting for file' }).waitFor();
    await queue.getByRole('button', { name: 'web-export.html Waiting for file' }).waitFor();
    assert.equal(await inbox.locator('input[type=file]').count(), 0);
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await queue.getByRole('button', { name: 'receipt.md Ready' }).waitFor();
    await inbox.getByRole('button', { name: 'Prepare pending' }).click();
    await queue.getByRole('button', { name: 'web-export.html Duplicate' }).waitFor();
    await queue.getByRole('button', { name: 'receipt.md Needs review' }).click();
    assert.equal(await inbox.getByLabel('Link original').count(), 0);
    await page.evaluate(() => window.fixture.writeExternal('receipt.md', '# Receipt\n\nUpdated'));
    await inbox.getByRole('button', { name: 'Import as note' }).click();
    await inbox.getByText('The source file changed. Scan again and review the new version.').waitFor();
    assert.equal(await page.evaluate(() => window.fixture.read('Imported/receipt.md')), null);
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await queue.getByRole('button', { name: 'receipt.md Waiting for file' }).waitFor();
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await queue.getByRole('button', { name: 'receipt.md Ready' }).waitFor();
    await inbox.getByRole('button', { name: 'Prepare for review' }).click();
    assert.match(await inbox.getByLabel('Review Markdown').inputValue(), /Updated/u);
    await inbox.getByRole('button', { name: 'Import as note' }).click();
    await queue.getByRole('button', { name: 'receipt.md Imported' }).waitFor();
    const receipt = await page.evaluate(() => window.fixture.read('Imported/receipt.md'));
    assert.match(receipt, /import_source_file: receipt\.md/u);
    assert.match(receipt, /Updated/u);
    assert.doesNotMatch(receipt, /Scanner|\]\(/u);
    assert.equal(await page.evaluate(() => window.fixture.readExternal('receipt.md')), '# Receipt\n\nUpdated');

    await page.evaluate(() => {
      window.fixture.writeExternal('ticket.md', '---\nimport_record: "crm:ticket-42"\n---\n# First delivery');
      window.fixture.writeExternal('ticket-copy.md', '---\nimport_record: "crm:ticket-42"\n---\n# Changed delivery');
    });
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await queue.getByRole('button', { name: 'ticket.md Waiting for file' }).waitFor();
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await queue.getByRole('button', { name: 'ticket.md Ready' }).click();
    await inbox.getByRole('button', { name: 'Prepare for review' }).click();
    await inbox.getByLabel('Review Markdown').fill('# My reviewed ticket');
    await inbox.getByLabel('Save metadata').uncheck();
    await inbox.getByRole('button', { name: 'Import as note' }).click();
    await queue.getByRole('button', { name: 'ticket.md Imported' }).waitFor();
    await queue.getByRole('button', { name: 'ticket-copy.md Ready' }).click();
    await inbox.getByRole('button', { name: 'Prepare for review' }).click();
    await queue.getByRole('button', { name: 'ticket-copy.md Duplicate' }).waitFor();
    assert.match(await details.innerText(), /Already imported as Imported\/ticket\.md/u);
    const savedTicket = await page.evaluate(() => window.fixture.read('Imported/ticket.md'));
    assert.match(savedTicket, /lode_import_record: crm:ticket-42[\s\S]*# My reviewed ticket/u);
    assert.equal(await page.evaluate(() => window.fixture.read('Imported/ticket-copy.md')), null);
    await inbox.getByRole('button', { name: 'Open imported note' }).click();
    await page.getByRole('button', { name: 'ticket', exact: true }).first().waitFor();
    await run('Open Import Inbox');

    await page.evaluate(() => window.fixture.allowMount(false));
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await inbox.getByText(/Could not scan the inbox.*Choose the external folder again/u).waitFor();
    await inbox.getByRole('button', { name: 'Watch folder', exact: true }).click();
    await queue.getByRole('button', { name: /^guide\.pdf /u }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
