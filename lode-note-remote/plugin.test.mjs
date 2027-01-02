import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const source = ['remote.js', 'webview.js'].map(name => readFileSync(new URL('./src/' + name, import.meta.url), 'utf8')).join('\n');
const load = (fetch, localStorage = new Map()) => new Function('fetch', 'localStorage', `const locales = {}; ${source}; return { target, encode, decode, digest, direction, request, binding, activate, mount };`)(fetch, {
  getItem: key => localStorage.get(key) ?? null, setItem: (key, value) => localStorage.set(key, value), removeItem: key => localStorage.delete(key),
});
const { target, encode, decode, digest, direction } = load();
const destination = target('owner/repo', 'feature/notes', 'folder/Note #1.md');
const sha = 'a'.repeat(40);
const signal = new AbortController().signal;

test('restrict destinations to encoded GitHub Markdown paths', () => {
  assert.equal(destination.url, 'https://api.github.com/repos/owner/repo/contents/folder/Note%20%231.md');
  for (const args of [['https://evil.test/a', 'main', 'a.md'], ['owner/repo', 'main', '../secret.md'], ['owner/repo', 'main', 'a.png'], ['owner/repo', '', 'a.md'], ['owner/repo', 'bad?ref', 'a.md']]) {
    assert.throws(() => target(...args));
  }
});
test('round trips exact Unicode, checks limits and rejects invalid UTF-8', async () => {
  const markdown = '\ufeff# Café 🌱\r\n';
  assert.equal(decode(encode(markdown)), markdown);
  assert.equal(await digest(markdown), createHash('sha256').update(markdown).digest('hex'));
  assert.throws(() => decode('/w=='));
  assert.throws(() => encode('a'.repeat(512 * 1024 + 1)));
});
test('sync only chooses direction with a shared baseline', () => {
  assert.equal(direction('a', 'a', null), 'equal');
  assert.equal(direction('a', 'b', null), 'conflict');
  assert.equal(direction('a', 'b', 'c'), 'conflict');
  assert.equal(direction('a', 'b', 'a'), 'pull');
  assert.equal(direction('a', 'b', 'b'), 'push');
});
test('bindings are isolated by project and note', () => {
  const { binding } = load();
  const a = binding('a', 'note.md');
  a.write({ base: 'x' });
  assert.equal(binding('a', 'note.md').read().base, 'x');
  assert.equal(binding('b', 'note.md').read(), null);
  assert.equal(binding('a', 'other.md').read(), null);
  a.write(null);
  assert.equal(a.read(), null);
});
test('reads exact branch and pushes only the reviewed SHA', async () => {
  const markdown = '# Hello';
  const calls = [];
  const { request } = load(async (url, options) => {
    calls.push({ url, options });
    return Response.json({ type: 'file', encoding: 'base64', size: 7, sha, content: encode(markdown) });
  });
  assert.deepEqual(await request(destination, 'test-token', signal), { sha, markdown });
  assert.equal(calls[0].url.searchParams.get('ref'), 'feature/notes');
  assert.equal(calls[0].options.redirect, 'error');
  await request(destination, 'test-token', signal, { markdown, sha });
  assert.deepEqual(JSON.parse(calls[1].options.body), { message: 'Update note', content: encode(markdown), sha, branch: 'feature/notes' });
  assert.equal(calls[1].options.method, 'PUT');
});
test('rejects unsupported files and HTTP conflicts', async () => {
  for (const file of [null, {type: 'dir'}, {type: 'file', encoding: 'base64', sha, size: 8, content: encode('a')}]) {
    await assert.rejects(load(async () => Response.json(file)).request(destination, 'token', signal), /not a supported Markdown file/);
  }
  await assert.rejects(load(async () => new Response('', {status: 409})).request(destination, 'token', signal, {sha, markdown: '# A'}), /409/);
});

function dialog() {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this.events = {}; this.value = ''; }
    append(...children) { this.children.push(...children); }
    replaceChildren() { this.children = []; }
    addEventListener(name, fn) { this.events[name] = fn; }
    setAttribute() {}
    *walk() { yield this; for (const child of this.children) yield* child.walk(); }
  }
  const root = new Element('root');
  root.ownerDocument = { createElement: tag => new Element(tag) };
  const find = (tag, text) => [...root.walk()].find(n => n.tag === tag && n.textContent === text);
  const click = async label => {
    const button = find('button', label);
    assert.ok(button && !button.disabled, label);
    button.events.click();
    for (let i = 0; button.disabled && i < 100; i++) await new Promise(resolve => setImmediate(resolve));
  };
  return { root, find, click };
}

test('command only offers notes and missing permissions prevent network access', async () => {
  const { activate, mount } = load(() => assert.fail('unexpected network request'));
  const { root, find } = dialog();
  let command, menu;
  activate({ commands: { register: (_, c) => command = c }, menus: { register: (_, __, m) => menu = m } });
  assert.equal(command.available({ kind: 'note', path: 'a.md' }), true);
  assert.equal(command.available({ kind: 'folder', path: 'a' }), null);
  assert.deepEqual(menu({ kind: 'folder', path: 'a' }), []);
  mount(root, {}, 'a.md', signal);
  assert.ok(find('p', 'Allow note access and device credentials in plugin settings.'));
});

test('dialog reviews divergent notes, blocks automatic overwrite and rejects stale local data', async () => {
  let local = 'local', remote = 'remote', writes = 0;
  const { mount, binding } = load(async (_, options) => {
    if (options.method === 'PUT') { writes++; return new Response('{}'); }
    return Response.json({ type: 'file', encoding: 'base64', sha, size: remote.length, content: encode(remote) });
  });
  binding('project', 'a.md').write({ repository: 'owner/repo', branch: 'main', path: 'a.md', base: null });
  const { root, find, click } = dialog();
  mount(root, { project: 'project', notes: { read: async () => local, update: async () => writes++ }, secrets: { get: async () => 'token' } }, 'a.md', signal);
  await click('Check revisions');
  assert.equal(find('button', 'Sync').disabled, true);
  assert.equal(find('button', 'Push local revision').disabled, false);
  assert.equal(find('button', 'Pull remote revision').disabled, false);
  local = 'edited';
  await click('Push local revision');
  assert.equal(writes, 0);
  assert.ok(find('p', 'The note changed. Check revisions again.'));
  assert.equal(find('button', 'Push local revision').disabled, true);
});
