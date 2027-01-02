import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createServer } from 'vite';

const app = process.env.LODE_APP_DIR ? resolve(process.env.LODE_APP_DIR) : fileURLToPath(new URL('../../Lode/', import.meta.url));
const { chromium, devices } = createRequire(resolve(app, 'package.json'))('playwright-core');
const entry = JSON.parse(readFileSync(new URL('./dist/catalog-entry.json', import.meta.url), 'utf8'));
const bundle = JSON.parse(readFileSync(new URL('./dist/' + entry.asset, import.meta.url), 'utf8'));

async function withPlanner({ mobile = false, modify = true, timeline = false, read = true, inlineBoard }, check) {
  const server = await createServer({ root: app, server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage(mobile ? devices['Pixel 7'] : { viewport: { width: 1320, height: 880 }, locale: 'en-US' });
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ manifest, webview, sha256, mobile, modify, timeline, read, inlineBoard }) => {
      const root = mobile ? '/private/Projects/Tasks fixture' : 'C:/Tasks fixture';
      const fence = String.fromCharCode(96).repeat(3);
      const text = new TextEncoder();
      const dirs = new Set([root]);
      const files = new Map(Object.entries({
        ...(inlineBoard ? {
          '00 Inline board.md': '# Board note\n\n::: ' + inlineBoard +
            '\n## Queue\n- [x] Release #work\n    Keep this detail.\n\n## Done\n:::\n\nKeep this paragraph.\n',
        } : {}),
        '00 Dashboard.md': '# Task dashboard\n\n[Work tasks](lode://plugin/lode-tools.tasks-planning/tasks?q=not+done%0Apath+includes+Work.md)\n\n' + fence + 'tasks\nnot done\nis not blocked\n' + fence + '\n' +
          (timeline ? '\n' + fence + 'objects\n#team rel:owns\n' + fence + '\n' : ''),
        'Work.md': '# Work\n\n- [ ] Draft 🆔 draft\n- [ ] Review ⛔ draft 🔁 every week 📅 2026-12-15\n' +
          '- [ ] Editorial 🔁 every month 📅 2026-12-20\n',
         'Board.md': '---\nkanban-plugin: board\n---\n\n## Backlog\n\n- [ ] First\n- [ ] Second\n    Details\n\n## Done\n\n**Complete**\n',
        'Calendar.md': '# Calendar fixture\n\n- [ ] **Send** 📅 2026-12-10 [Scheduled ::  2026-12-10 ] 🛫 2026-12-10 ^send\n',
        ...(timeline ? {
          'Project schema.md': '---\naliases: ["#project"]\nlode-tag-schema:\n  fields:\n    status: [open, closed]\n    owner: text\n  required: [owner]\n  links:\n    owner: person\n---',
          'Review.md': '---\nstatus: pending\nowner: "[[Launch]]"\n---\n#project',
          'Projects.md': '- #team [name:: Jo] owns:: [[Launch]]\n\n' + fence + 'records\n- type: project\n  name: Launch\n  cites: "[[Work]]"\n' + fence,
          'Decisions.base': "filters: 'meeting == true'\nviews:\n  - type: lode-tools.tasks-planning:records\n    name: Decisions\n",
          'Meeting.md': '---\nmeeting: true\n---\n' + fence + 'records\n- type: decision\n  owner: Kim\n  votes: 2\n  accepted: false\n- type: issue\n  owner: Lee\n' + fence,
          'Excluded.md': fence + 'records\n- type: issue\n  owner: Other\n' + fence,
          'Follow-ups.base': "filters: 'timeline_record == true'\nviews:\n  - type: lode-tools.tasks-planning:contact-timeline\n    name: Follow-ups\n",
          'Client.md': '---\ntimeline_record: true\npeople: ["[[Dana]]"]\ndue: 2026-12-17\n---',
          'Dana.md': '---\ntimeline_record: true\n---',
          'Reply.md': '---\ntimeline_for: "[[Client]]"\ndate: 2026-12-08\nawaiting_reply: true\n---\n\n- [ ] Send quote 📅 2026-12-09\n- [x] Draft quote',
        } : {}),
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
        JSON.stringify({ inbox: 'Planning/Tasks.md', view: 'calendar', weekStart: 0, states: ['Blocked', 'Waiting for review'] }));
      localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
        project: root, id: manifest.id, fingerprint: sha256,
        permissions: manifest.permissions.filter((permission) =>
          (modify || permission !== 'vault:modify') && (read || permission !== 'vault:read')),
      }]));
      window.readNote = (name) => new TextDecoder().decode(files.get(root + '/' + name));
      window.writeNote = (name, source) => files.set(root + '/' + name, text.encode(source));
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command, args = {}) {
          const { path, rid } = args;
          switch (command) {
            case 'mobile_projects': return args.action.type === 'list' ? ['Tasks fixture'] : root;
            case 'select_project_folder': return root;
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return dirs.has(path) || files.has(path);
            case 'plugin:fs|read_dir':
              return [...dirs, ...files.keys()].filter((file) => file.startsWith(path + '/') && !file.slice(path.length + 1).includes('/'))
                .map((file) => ({ name: file.slice(path.length + 1), ...metadata(file) }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
            case 'plugin:fs|read_file': return [...(files.get(path) ?? new Uint8Array())];
            case 'save_project_text': {
              const current = new TextDecoder().decode(files.get(path));
              if (current !== args.previous) return current;
              files.set(path, text.encode(args.markdown));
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
                    window.plannerPlatform = api.platform;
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
    }, { manifest: bundle.manifest, webview: bundle.webview, sha256: entry.sha256, mobile, modify, timeline, read, inlineBoard });
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded', timeout: 35_000 });
    await page.getByRole('button', { name: 'Open project', exact: true }).first().click({ timeout: 35_000 });
    await (mobile ? page : page.getByRole('dialog')).getByRole('button', { name: mobile ? 'Tasks fixture' : 'Open folder…', exact: true }).click();
    await page.waitForFunction(() => window.plannerActivation, undefined, { timeout: 35_000 });
    assert.equal(await page.evaluate(() => window.plannerActivation), 'ready');
    assert.equal(await page.evaluate(() => window.plannerPlatform), mobile ? 'mobile' : 'desktop');

    const run = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>' + name);
      await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) }).click();
    };
    await check(page, run);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
}

test('meeting notes opens alongside planner and review commands', () =>
  withPlanner({}, async (page, run) => {
    await run('Open calendar for meeting notes');
    await page.getByLabel('Calendar export (.ics)').setInputFiles({
      name: 'planning.ics', mimeType: 'text/calendar',
      buffer: Buffer.from('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:planning\r\nDTSTART:20270104T120000Z\r\nSUMMARY:Planning meeting\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'),
    });
    await page.getByRole('option', { name: /Planning meeting/ }).waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    const search = page.getByRole('combobox', { name: 'Search the command palette' });
    for (const title of ['Mark reviewed', 'Open task planner']) {
      await search.fill('>' + title);
      await page.getByRole('option').getByText(title, { exact: true }).waitFor();
    }
  }));

for (const mobile of [false, true]) {
  test(`task page on ${mobile ? 'mobile' : 'desktop'}`, () =>
    withPlanner({ mobile, modify: false }, async (page, run) => {
      const query = 'not done\npath includes Work.md';
      if (mobile) {
        await run('Open task page');
        await page.locator('.task-page textarea').fill(query);
      } else {
        await run('Switch to Read');
        await page.getByText('Work tasks', { exact: true }).click();
      }
      const tab = page.locator('.task-page');
      await tab.getByText('Draft', { exact: true }).waitFor();
      assert.equal(await tab.locator('textarea').inputValue(), query);
      assert.equal(await tab.getByRole('checkbox').count(), 3);
      await tab.getByRole('button', { name: 'Save', exact: true }).click();
      await tab.locator('textarea').fill('description includes Editorial');
      await tab.getByText('not done · path includes Work.md').click();
      assert.equal(await tab.locator('textarea').inputValue(), query);
    }));
}

for (const { mobile, name } of [
  { mobile: false, name: 'lode-tools.kanban/board' },
  { mobile: true, name: 'lode-tools.tasks-planning/board' },
]) {
  test(`inline board preserves the ${name} fence on ${mobile ? 'mobile' : 'desktop'}`, { timeout: 60_000 }, () =>
    withPlanner({ mobile, inlineBoard: name }, async (page, run) => {
      const board = page.getByRole('region', { name: 'Kanban board', exact: true });
      const card = board.getByRole('checkbox', { name: 'Complete Release' });
      await card.waitFor();
      assert.equal(await card.isChecked(), true);
      await card.click();
      await page.waitForFunction(() => window.readNote('00 Inline board.md').includes('- [ ] Release #work'));
      const source = await page.evaluate(() => window.readNote('00 Inline board.md'));
      assert.equal(source, '# Board note\n\n::: ' + name +
        '\n## Queue\n- [ ] Release #work\n    Keep this detail.\n\n## Done\n:::\n\nKeep this paragraph.\n');
      await board.getByLabel('Actions for Release').click();
      await board.getByRole('button', { name: 'Archive card', exact: true }).click();
      await board.getByRole('button', { name: 'Archive (1)', exact: true }).click();
      await board.getByLabel('Actions for Release').click();
      await board.getByLabel('Move Release to column').selectOption({ label: 'Done' });
      await page.waitForFunction(() => window.readNote('00 Inline board.md').includes('## Done\n- [ ] Release #work\n    Keep this detail.'));

      await run('Switch to Read');
      const readBoard = page.getByRole('article', { name: 'Markdown preview' }).getByRole('region', { name: 'Kanban board', exact: true });
      await readBoard.getByText('Keep this detail.').waitFor();
      assert.equal(await readBoard.getByRole('button', { name: 'Add column', exact: true }).count(), 0);
    }));
}

for (const mobile of [false, true]) {
  test(`index inspector follows a task into the editor on ${mobile ? 'mobile' : 'desktop'}`, { timeout: 60_000 }, () =>
    withPlanner({ mobile, modify: false }, async (page, run) => {
      await run('Browse index');
      const view = page.locator('.index-inspector');
      await view.getByLabel('Text or path').fill('Editorial');
      await view.getByText(/"due": "2026-12-20"/).waitFor();
      await view.getByRole('button', { name: /Open source/ }).click();
      await page.locator('.cm-content').getByText(/Editorial/).first().click();
      await page.keyboard.press('Control+End');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await run('Inspect at cursor');
      assert.match(await view.innerText(), /"due": "2026-12-20"/);
      await view.getByText('Browse indexed note').click();
      await view.getByLabel('Record type').selectOption('task');
      assert.equal(await view.locator('.results button').count(), 3);
    }));
  test(`schema validation checks typed links and jumps to a missing field on ${mobile ? 'mobile' : 'desktop'}`, { timeout: 60_000 }, () =>
    withPlanner({ mobile, timeline: true, modify: false }, async (page, run) => {
      await run('Validate tag schemas');
      const view = page.locator('.schema-report');
      await view.getByText(/Link points to the wrong type/).waitFor();
      await view.getByText(/Invalid field value/).waitFor();
      await view.getByLabel('Filter issues').fill('Projects.md');
      await view.getByText(/Required field is missing/).click();
      await page.locator('.cm-content').getByText(/owns/).first().waitFor();
    }));
  test(`object explorer follows labeled edges on ${mobile ? 'mobile' : 'desktop'}`, { timeout: 60_000 }, () =>
    withPlanner({ mobile, timeline: true }, async (page, run) => {
      if (!mobile) {
        await run('Switch to Read');
        await page.locator('.object-explorer.embedded .source').getByText(/Projects.md/).waitFor();
        await run('Switch to Live Preview');
      }
      await run('Open object explorer');
      const view = page.locator('.object-explorer:not(.embedded)');
      await view.getByLabel('Query objects').fill('kind:bullet #team');
      await view.getByText('owns', { exact: true }).waitFor();
      await view.getByRole('button', { name: 'Launch', exact: true }).click();
      await view.getByText('cites', { exact: true }).waitFor();
      await view.getByRole('button', { name: 'Jo', exact: true }).click();
      await view.locator('.center').click();
      await page.locator('.cm-content').getByText(/owns/).first().waitFor();
    }));
  test(`contact timeline shows linked activity and task reasons on ${mobile ? 'mobile' : 'desktop'}`, { timeout: 60_000 }, () =>
    withPlanner({ mobile, timeline: true }, async (page, run) => {
      await page.clock.setFixedTime(new Date(2026, 11, 10, 12));
      await run('Open Base · Follow-ups');
      const base = page.getByRole('region', { name: 'Follow-ups.base', exact: true });
      await base.getByText('Awaiting your reply', { exact: true }).waitFor();
      await base.getByText('Due soon ·', { exact: false }).waitFor();
      await base.getByText('Overdue ·', { exact: false }).waitFor();
      const record = base.getByLabel('Record', { exact: true });
      assert.deepEqual(await record.locator('option').allTextContents(), ['Client', 'Dana']);
      await base.getByRole('button', { name: 'Dana', exact: true }).waitFor();
      await base.getByText('2026-12-08', { exact: true }).waitFor();
      assert.equal(await base.getByText('Draft quote', { exact: true }).count(), 0);
      await record.selectOption('Dana.md');
      await base.getByText('No open tasks.', { exact: true }).waitFor();
      await record.selectOption('Client.md');
      await base.getByRole('button', { name: 'Send quote', exact: true }).last().click();
      await page.locator('[data-note-path="Reply.md"] .cm-content').waitFor();
    }));
}

for (const mobile of [false, true]) {
  test(`records expand filtered notes and edit typed fields on ${mobile ? 'mobile' : 'desktop'}`, { timeout: 60_000 }, () =>
    withPlanner({ mobile, timeline: true }, async (page, run) => {
      await run('Open Base · Decisions');
      const view = page.locator('.record-view');
      await view.getByText('Lee', { exact: true }).waitFor();
      assert.equal(await view.locator('tbody tr').count(), 2);
      await view.getByLabel('Record type', { exact: true }).selectOption('decision');
      await view.getByRole('button', { name: 'Edit', exact: true }).click();
      await view.getByLabel('owner').fill('Alex');
      await view.getByLabel('accepted').check();
      await view.getByLabel('votes').fill('5');
      await view.getByRole('button', { name: 'Save' }).click();
      await view.getByText('Alex', { exact: true }).waitFor();
      assert.match(await page.evaluate(() => window.readNote('Meeting.md')), /owner: "Alex"\n  votes: 5\n  accepted: true\n- type: issue\n  owner: Lee/);
    }));
}

for (const modify of [true, false]) {
  test(`record creation with modify=${modify}`, { timeout: 60_000 }, () =>
    withPlanner({ modify }, async (page, run) => {
      const before = await page.evaluate(() => window.readNote('00 Dashboard.md'));
      await run('Edit note records');
      const view = page.locator('.record-view');
      await view.getByText('Add record').click();
      await view.getByLabel('owner').fill('Jo');
      await view.getByText('Save', { exact: true }).click();
      if (modify) {
        await view.getByText('Jo', { exact: true }).waitFor();
        assert.ok((await page.evaluate(() => window.readNote('00 Dashboard.md'))).startsWith(before));
      } else {
        await view.getByRole('alert').waitFor();
        assert.equal(await page.evaluate(() => window.readNote('00 Dashboard.md')), before);
      }
    }));
}

test('planner explains denied note access', () =>
  withPlanner({ read: false }, async (page, run) => {
    await run('Open task planner');
    await page.getByRole('dialog').getByText('Allow note access to load project data.', { exact: true }).waitFor();
  }));

test('task page respects denied note access', () =>
  withPlanner({ read: false }, async (page, run) => {
    await run('Open task page');
    await page.getByText('Allow note access to load project data.', { exact: true }).waitFor();
  }));

test('schema validation respects denied note access', { timeout: 60_000 }, () =>
  withPlanner({ read: false }, async (page, run) => {
    await run('Validate tag schemas');
    await page.getByText('Allow note access to load project data.', { exact: true }).waitFor();
  }));

test('contact timeline respects a denied note read grant', { timeout: 60_000 }, () =>
  withPlanner({ timeline: true, read: false }, async (page, run) => {
    await run('Open Base · Follow-ups');
    const base = page.getByRole('region', { name: 'Follow-ups.base', exact: true });
    await base.getByText('Allow Tasks and Planning to read project notes to show this timeline.').waitFor();
    assert.equal(await base.getByText('Send quote', { exact: true }).count(), 0);
  }));

test('installed planner updates task queries, recurring tasks, and Markdown boards', { timeout: 90_000 }, () =>
  withPlanner({}, async (page, run) => {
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

    await page.locator('button[data-tree-path="Board.md"]').click();
    await page.locator('[data-note-path="Board.md"]').waitFor();
    await run('Open Markdown board');
    const board = page.getByRole('dialog', { name: 'Board — Markdown board', exact: true });
    const backlog = board.getByRole('region', { name: 'Backlog' });
    const done = board.getByRole('region', { name: 'Done' });
    await backlog.getByRole('button', { name: 'Move Second' }).dragTo(backlog.getByRole('button', { name: 'Move First' }), { targetPosition: { x: 15, y: 4 } });
    await board.getByRole('status').filter({ hasText: 'Card moved to Backlog.' }).waitFor();
    assert.match(await page.evaluate(() => window.readNote('Board.md')), /## Backlog\n\n- \[ \] Second\n    Details\n- \[ \] First/u);
    await backlog.getByRole('button', { name: 'Move Second' }).press('Enter');
    await board.getByLabel('Destination').selectOption({ label: 'End of Done' });
    await board.getByRole('button', { name: 'Move card', exact: true }).click();
    await done.getByRole('button', { name: 'Move Second (completed)', exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.readNote('Board.md')), /## Done\n\n\*\*Complete\*\*\n\n- \[x\] Second\n    Details/u);

    const external = await page.evaluate(() => {
      const changed = window.readNote('Board.md').replace('First', 'Externally edited');
      window.writeNote('Board.md', changed);
      return changed;
    });
    await backlog.getByRole('button', { name: 'Move First' }).click();
    await board.getByLabel('Destination').selectOption({ label: 'End of Done' });
    await board.getByRole('button', { name: 'Move card', exact: true }).click();
    await board.getByRole('alert').filter({ hasText: 'The note changed' }).waitFor();
    assert.equal(await page.evaluate(() => window.readNote('Board.md')), external);
    await board.getByRole('button', { name: 'Reload board' }).click();
    await backlog.getByRole('button', { name: 'Move Externally edited' }).waitFor();
    await board.getByRole('button', { name: 'Close dialog' }).click();
    await page.locator('button[data-tree-path="Work.md"]').click();
    await page.locator('[data-note-path="Work.md"]').waitFor();

    await run('Manage plugins');
    const settings = page.getByRole('dialog', { name: 'Official plugins' });
    await settings.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Tasks and Planning/ }).click();
    await settings.getByRole('switch', { name: 'Enable Tasks and Planning for this project' }).click();
    await settings.getByText('Off for this project', { exact: true }).waitFor();
    await settings.getByRole('button', { name: 'Close dialog' }).click();
    await editorial.last().click();
    await page.waitForFunction(() => window.readNote('Work.md').includes('- [x] Editorial 🔁 every month 📅 2027-01-20'));
    assert.doesNotMatch(await page.evaluate(() => window.readNote('Work.md')), /📅 2027-02-20/u);
  }));

test('calendar drops update only the date represented by the dragged task or date handle', { timeout: 60_000 }, () =>
  withPlanner({}, async (page, run) => {
    await page.clock.setFixedTime(new Date(2026, 11, 10, 12));
    await run('Open task calendar');
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning', exact: true });
    const cell = (day, count) => planner.getByRole('button', {
      name: new RegExp(`December ${day}, 2026, ${count} task`),
    });
    const card = planner.getByRole('list', { name: 'Calendar tasks' }).getByRole('listitem');
    const source = () => page.evaluate(() => window.readNote('Calendar.md'));
    let expected = await source();
    await cell(10, 1).click();
    await card.getByText('Scheduled', { exact: true }).dragTo(cell(11, 0));
    await cell(11, 1).waitFor();
    expected = expected.replace('[Scheduled ::  2026-12-10 ]', '[Scheduled ::  2026-12-11 ]');
    assert.equal(await source(), expected);

    await card.getByText('Due', { exact: true }).dragTo(cell(12, 0));
    await cell(12, 1).waitFor();
    expected = expected.replace('📅 2026-12-10', '📅 2026-12-12');
    assert.equal(await source(), expected);

    await card.dragTo(cell(13, 0), { sourcePosition: { x: 3, y: 3 } });
    await cell(13, 1).waitFor();
    expected = expected.replace('🛫 2026-12-10', '🛫 2026-12-13');
    assert.equal(await source(), expected);
    await cell(10, 0).waitFor();
    await cell(13, 1).click();
    await card.getByText('Starts', { exact: true }).waitFor();
  }));

for (const mobile of [false, true]) {
  test(`custom states on ${mobile ? 'mobile' : 'desktop'}`, () =>
    withPlanner({ mobile }, async (page, run) => {
      await run('Browse index');
      const view = page.locator('.index-inspector');
      await view.getByLabel('Text or path').fill('Editorial');
      await view.getByRole('button', { name: /Open source/ }).click();
      await page.locator('.cm-content').getByText(/Editorial/).first().click();
      await page.keyboard.press('Control+End');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await run('Cycle task status');
      await run('Cycle task status');
      await page.waitForFunction(() => window.readNote('Work.md').includes('[state:: Blocked]'));
      await run('Open task planner');
      const planner = page.getByRole('dialog', { name: 'Tasks and Planning', exact: true });
      await planner.getByRole('button', { name: 'Kanban', exact: true }).click();
      const card = planner.getByRole('list', { name: 'Blocked tasks', exact: true });
      await card.getByLabel('Status for Editorial').selectOption({ label: 'Waiting for review' });
      await planner.getByLabel('Filter by task state').selectOption({ label: 'Waiting for review' });
      await planner.getByRole('list', { name: 'Waiting for review tasks' }).getByText('Editorial', { exact: true }).waitFor();
      assert.equal(await planner.locator('.task-card').count(), 1);
    }));
}

test('planner Kanban edits the source task and remembers card order after reopening', { timeout: 60_000 }, () =>
  withPlanner({}, async (page, run) => {
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning', exact: true });
    const openBoard = async () => {
      await run('Open task planner');
      await planner.getByRole('button', { name: 'Kanban', exact: true }).click();
      await planner.getByLabel('Filter tasks').fill('Work.md');
    };
    const todo = planner.getByRole('list', { name: 'To do tasks', exact: true });
    const doing = planner.getByRole('list', { name: 'In progress tasks', exact: true });
    const card = (lane, title) => lane.locator('.task-card').filter({ has: page.getByRole('button', { name: 'Edit ' + title, exact: true }) });
    const titles = (lane) => lane.locator('.task-title').allTextContents();
    const source = () => page.evaluate(() => window.readNote('Work.md'));
    const original = await source();

    await openBoard();
    await card(todo, 'Editorial').dragTo(card(todo, 'Review'), { sourcePosition: { x: 4, y: 4 }, targetPosition: { x: 4, y: 3 } });
    await planner.getByText('Card moved to To do.', { exact: true }).waitFor();
    assert.deepEqual(await titles(todo), ['Editorial', 'Review', 'Draft']);
    assert.equal(await source(), original);

    const review = card(todo, 'Review');
    await review.getByRole('button', { name: 'Edit card details for Review' }).click();
    await review.getByLabel('Priority', { exact: true }).selectOption('high');
    await review.getByLabel('Due date', { exact: true }).fill('2026-12-31');
    await review.getByLabel('Assignee', { exact: true }).fill('Dana Lee');
    await review.getByRole('button', { name: 'Save details' }).click();
    await review.getByText('Assigned to Dana Lee').waitFor();
    assert.equal(await source(), original.replace('📅 2026-12-15', '📅 2026-12-31 ⏫ [assignee:: Dana Lee]'));
    await planner.getByRole('button', { name: 'Close dialog' }).click();

    await openBoard();
    await card(todo, 'Review').getByText('Assigned to Dana Lee').waitFor();
    assert.deepEqual(await titles(todo), ['Editorial', 'Review', 'Draft']);
    await card(todo, 'Review').dragTo(planner.getByRole('region', { name: 'In progress', exact: true }),
      { sourcePosition: { x: 4, y: 4 } });
    await card(doing, 'Review').waitFor();
    assert.match(await source(), /\[assignee:: Dana Lee\] <!-- lode-task:doing -->/u);
  }));

test('named planner filters restore the view and filter fields across planner sessions', { timeout: 60_000 }, () =>
  withPlanner({}, async (page, run) => {
    await page.clock.setFixedTime(new Date(2026, 11, 21, 12));
    await run('Open task planner');
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning', exact: true });
    const close = planner.getByRole('button', { name: 'Close dialog' });
    const saved = planner.getByLabel('Saved filters', { exact: true });
    const search = planner.getByLabel('Filter tasks', { exact: true });
    const priority = planner.getByLabel('Filter by priority');
    const date = planner.getByLabel('Filter by date');
    const dependencies = planner.getByLabel('Filter by dependencies');
    const completed = planner.getByLabel('Show completed');
    const planningDates = planner.getByLabel('Planning dates');
    await planningDates.selectOption('due');
    await planner.getByRole('button', { name: 'Inbox', exact: true }).click();
    await search.fill('Work.md');
    await priority.selectOption('normal');
    await date.selectOption('overdue');
    await dependencies.selectOption('unblocked');
    await completed.check();
    await planner.getByRole('button', { name: 'Save current filters' }).click();
    await planner.getByLabel('Filter name').fill('Overdue and unblocked');
    await planner.getByRole('button', { name: 'Save filter', exact: true }).click();
    await planner.getByText('Filter saved.', { exact: true }).waitFor();
    await close.click();

    await run('Open task planner');
    assert.equal(await planningDates.inputValue(), 'all');
    await saved.selectOption('Overdue and unblocked');
    assert.equal(await search.inputValue(), 'Work.md');
    assert.equal(await priority.inputValue(), 'normal');
    assert.equal(await date.inputValue(), 'overdue');
    assert.equal(await dependencies.inputValue(), 'unblocked');
    assert.equal(await completed.isChecked(), true);
    const tasks = planner.getByRole('list', { name: 'Task inbox' });
    await tasks.getByText('Editorial', { exact: true }).waitFor();
    assert.equal(await tasks.getByRole('listitem').count(), 1);
    await planner.getByRole('button', { name: 'Calendar', exact: true }).click();
    assert.equal(await planningDates.inputValue(), 'due');
    await saved.selectOption('Overdue and unblocked');
    await planner.getByRole('button', { name: 'Remove saved filter' }).click();
    await planner.getByText('Filter removed.', { exact: true }).waitFor();
    await close.click();

    await run('Open task planner');
    await planningDates.waitFor();
    assert.equal(await saved.count(), 0);
  }));

test('mobile board moves use the touch controls and save to the note', { timeout: 60_000 }, () =>
  withPlanner({ mobile: true }, async (page, run) => {
    await run('Open task planner');
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning' });
    await planner.getByRole('button', { name: 'Kanban', exact: true }).tap();
    await planner.getByLabel('Filter tasks').fill('Work.md');
    const todo = planner.getByRole('list', { name: 'To do tasks', exact: true });
    await todo.getByRole('button', { name: 'Move up: Editorial' }).tap();
    await planner.getByText('Card moved to To do.', { exact: true }).waitFor();
    assert.deepEqual(await todo.locator('.task-title').allTextContents(), ['Editorial', 'Review', 'Draft']);
    await planner.getByRole('button', { name: 'Close dialog' }).tap();

    await page.getByRole('button', { name: 'Toggle project sidebar' }).tap();
    await page.locator('button[data-tree-path="Board.md"]').tap();
    await page.locator('[data-note-path="Board.md"]').waitFor();
    await run('Open Markdown board');
    const board = page.getByRole('dialog', { name: 'Board — Markdown board' });
    await board.getByRole('button', { name: 'Move First' }).tap();
    await board.getByLabel('Destination').selectOption({ label: 'End of Done' });
    await board.getByRole('button', { name: 'Move card', exact: true }).tap();
    await board.getByRole('status').filter({ hasText: 'Card moved to Done.' }).waitFor();
    assert.match(await page.evaluate(() => window.readNote('Board.md')), /\*\*Complete\*\*\n\n- \[x\] First/u);
  }));

test('board moves respect a denied note modification grant', { timeout: 60_000 }, () =>
  withPlanner({ modify: false }, async (page, run) => {
    const source = await page.evaluate(() => window.readNote('Board.md'));
    await page.locator('button[data-tree-path="Board.md"]').click();
    await page.locator('[data-note-path="Board.md"]').waitFor();
    await run('Open Markdown board');
    const board = page.getByRole('dialog', { name: 'Board — Markdown board' });
    await board.getByRole('button', { name: 'Move First' }).click();
    await board.getByLabel('Destination').selectOption({ label: 'End of Done' });
    await board.getByRole('button', { name: 'Move card', exact: true }).click();
    await board.getByRole('alert').filter({ hasText: 'needs vault:modify' }).waitFor();
    assert.equal(await page.evaluate(() => window.readNote('Board.md')), source);
    await board.getByRole('button', { name: 'Close dialog' }).click();

    await run('Open task planner');
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning' });
    await planner.getByRole('button', { name: 'Kanban', exact: true }).click();
    await planner.getByRole('button', { name: 'Edit card details for First', exact: true }).click();
    await planner.getByLabel('Assignee', { exact: true }).fill('Dana');
    await planner.getByRole('button', { name: 'Save details' }).click();
    await planner.getByRole('alert').filter({ hasText: 'needs vault:modify' }).waitFor();
    assert.equal(await page.evaluate(() => window.readNote('Board.md')), source);
  }));
