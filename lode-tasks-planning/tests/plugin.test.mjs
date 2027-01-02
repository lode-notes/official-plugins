import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const { outputFiles: [{ text: source }] } = await build({
  entryPoints: [fileURLToPath(new URL('../src/runbooks/webview.js', import.meta.url))],
  bundle: true, format: 'iife', globalName: 'LodeWebviewPlugin', write: false,
});
const template = 'id: rehearsal\r\nRehearsal\r\n- [ ] Check bags\r\n- [ ] Wait outside | 1m 5s\r\n- [x] Preheat | 30s';

// Model the host's render-hook lifetime and only the DOM operations used by the card.
class Element extends EventTarget {
  children = [];
  attributes = new Map();
  hidden = false;
  textContent = '';

  constructor(document, tagName) {
    super();
    this.ownerDocument = document;
    this.tagName = tagName;
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  closest(selector) {
    assert.equal(selector, '[data-embed-path]');
    return this.attributes.has('data-embed-path') ? this : this.parentElement?.closest(selector) ?? null;
  }
  querySelectorAll(selector) {
    assert.equal(selector, 'pre > code.language-lode-runbook');
    return this.find((node) => node.tagName === 'code' && node.className === 'language-lode-runbook');
  }
  find(matches) { return this.children.flatMap((node) => [...(matches(node) ? [node] : []), ...node.find(matches)]); }
  append(...children) {
    children.forEach((child) => { child.parentElement = this; });
    this.children.push(...children);
  }
  insert(node, offset) {
    const parent = this.parentElement;
    node.parentElement = parent;
    parent.children.splice(parent.children.indexOf(this) + offset, 0, node);
  }
  after(node) { this.insert(node, 1); }
  before(node) { this.insert(node, 0); }
  remove() { this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); }
}

function harness({ local = new Map(), project = 'Test project', settings = {} } = {}) {
  const window = new EventTarget();
  const intervals = new Set();
  const hooks = new Map();
  const settingsListeners = new Set();
  const disposals = [];
  let now = 100_000;
  window.localStorage = {
    getItem: (key) => local.get(key) ?? null,
    setItem: (key, value) => local.set(key, value),
    removeItem: (key) => local.delete(key),
  };
  window.setInterval = (fn) => { intervals.add(fn); return fn; };
  window.clearInterval = (fn) => { intervals.delete(fn); };
  const document = { defaultView: window, createElement: (tag) => new Element(document, tag) };
  const { activate } = runInNewContext(`${source}\nLodeWebviewPlugin`, { Date: { now: () => now } });
  activate({
    document, project, get settings() { return settings; },
    onSettingsChange(fn) { settingsListeners.add(fn); return () => settingsListeners.delete(fn); },
    onDispose: (fn) => disposals.push(fn), addStyle() {},
    markdown: { registerRenderHook: (surface, hook) => hooks.set(surface, hook) },
  });

  function mount(text = template, path = 'Checklist.md', surface = 'reading', embedded = false) {
    const root = document.createElement('div');
    if (embedded) root.setAttribute('data-embed-path', path);
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.className = 'language-lode-runbook';
    code.textContent = text;
    pre.append(code);
    root.append(pre);
    const lifetime = new AbortController();
    const cleanup = hooks.get(surface)(root, { path, signal: lifetime.signal });
    const unmount = () => {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      cleanup();
    };
    disposals.push(unmount);
    return {
      root, pre, code, unmount,
      nodes: (tag) => root.find((node) => node.tagName === tag),
      label: (text) => root.find((node) => node.textContent === text)[0],
      click(name) {
        const control = root.find((node) => node.tagName === 'button' &&
          (node.attributes.get('aria-label') ?? node.textContent) === name)[0];
        assert.ok(control, `Missing button: ${name}`);
        control.dispatchEvent(new Event('click'));
      },
    };
  }
  return {
    mount, local, intervals, window, settingsListeners,
    setSettings(values) { settings = values; settingsListeners.forEach((fn) => fn(values)); },
    advance(milliseconds) {
      now += milliseconds;
      for (const tick of intervals) tick();
    },
    dispose() { disposals.reverse().forEach((dispose) => dispose()); },
  };
}

function check(card, index, checked) {
  const input = card.nodes('input')[index];
  input.checked = checked;
  input.dispatchEvent(new Event('change'));
}

test('display settings update both mounted views without changing saved progress', () => {
  const host = harness({ settings: { 'show-progress': false, 'strike-completed': true } });
  const reading = host.mount();
  const preview = host.mount(template, 'Checklist.md', 'live-preview');
  check(reading, 0, true);
  for (const view of [reading, preview]) {
    assert.equal(view.label('2/3 complete').hidden, true);
    assert.match(view.nodes('section')[0].className, /lode-runbook-strike-completed/u);
  }
  host.setSettings({});
  for (const view of [reading, preview]) {
    assert.equal(view.label('2/3 complete').hidden, false);
    assert.equal(view.nodes('section')[0].className, 'lode-runbook');
    assert.equal(view.nodes('input')[0].checked, true);
    view.unmount();
  }
  assert.equal(host.settingsListeners.size, 0);
  host.dispose();
});

test('shares reusable progress across views and embeds, but scopes it by note and project', () => {
  const host = harness();
  const reading = host.mount();
  const preview = host.mount(template, 'Checklist.md', 'live-preview');
  const embed = host.mount(template, 'Checklist.md', 'reading', true);
  const copy = host.mount(template, 'Copy.md');
  check(reading, 0, true);
  for (const view of [reading, preview, embed]) {
    assert.ok(view.label('2/3 complete'));
    assert.equal(view.code.textContent, template);
  }
  assert.ok(copy.label('1/3 complete'));
  const otherProject = harness({ local: host.local, project: 'Other project' });
  assert.ok(otherProject.mount().label('1/3 complete'));

  const reopened = harness({ local: host.local });
  const card = reopened.mount();
  assert.ok(card.label('2/3 complete'));
  card.click('Reset run');
  assert.ok(card.label('1/3 complete'));
  assert.deepEqual(card.nodes('input').map(({ checked }) => checked), [false, false, true]);
  assert.equal(host.local.size, 0);
});

test('refreshes other windows after a storage change without overwriting newer step state', () => {
  const first = harness();
  const second = harness({ local: first.local });
  const left = first.mount();
  const right = second.mount();
  check(left, 0, true);
  const [key] = first.local.keys();
  assert.ok(right.label('1/3 complete'));
  check(right, 1, true);
  first.window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  assert.ok(left.label('3/3 complete'));
  assert.ok(right.label('3/3 complete'));
  second.dispose();
  assert.equal(right.pre.hidden, false);
});

test('uses elapsed time, allows independent pause and resume, and tears down timers on unmount', () => {
  const host = harness();
  let card = host.mount();
  card.click('Start timer for Wait outside');
  card.click('Start timer for Preheat');
  host.advance(15_100);
  card.click('Pause timer for Wait outside');
  assert.ok(card.label('0:50'));
  assert.ok(card.label('0:15'));
  assert.equal(host.intervals.size, 1);
  card.unmount();
  assert.equal(host.intervals.size, 0);
  assert.equal(card.pre.hidden, false);
  assert.equal(card.nodes('section').length, 0);

  host.advance(20_000);
  card = host.mount();
  assert.ok(card.label('Time’s up'));
  assert.ok(card.label('0:50'));
  assert.ok(card.label('Paused'));
  card.click('Resume timer for Wait outside');
  host.advance(49_900);
  assert.equal(card.root.find((node) => node.textContent === 'Time’s up').length, 2);
  assert.equal(host.intervals.size, 0);
  card.click('Reset timer for Wait outside');
  assert.ok(card.label('1:05'));
  assert.deepEqual(card.nodes('input').map(({ checked }) => checked), [false, false, true]);
  card.click('Restart timer for Preheat');
  card.click('Reset run');
  assert.equal(host.intervals.size, 0);
  assert.equal(card.root.find((node) => node.textContent === 'Ready').length, 2);
});

test('keeps invalid fences visible and never applies stale progress to an edited template', () => {
  const host = harness();
  const original = host.mount();
  check(original, 0, true);
  const edited = host.mount(template.replace('Check bags', 'Check passes'));
  assert.ok(edited.label('1/3 complete'));

  for (const invalid of ['id: UPPER\nTitle\n- [ ] Step', 'id: valid\nTitle\n- [ ] Step | 25h',
    'id: valid\nTitle\n- [ ] Step | 0s', 'id: valid\nTitle\n- [ ] Step |', 'id: valid\nTitle\n- Step']) {
    const card = host.mount(invalid);
    assert.equal(card.pre.hidden, false);
    assert.equal(card.nodes('input').length, 0);
    assert.match(card.nodes('p')[0].textContent, /^Runbooks: /u);
  }
});

test('continues in the current window when storage cannot be written', () => {
  const host = harness();
  host.window.localStorage.setItem = () => { throw new Error('Storage unavailable'); };
  const card = host.mount();
  check(card, 0, true);
  assert.ok(card.label('2/3 complete'));
  assert.equal(card.nodes('small')[0].hidden, false);
  card.unmount();
  const reopened = host.mount();
  assert.ok(reopened.label('2/3 complete'));
  reopened.click('Reset run');
  assert.ok(reopened.label('1/3 complete'));
});
