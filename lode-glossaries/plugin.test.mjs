import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findDefinition, glossaryTarget, isReference } from './src/glossary.js';
import { activate } from './src/webview.js';

test('settings independently register and remove the definition hooks', () => {
  const hooks = new Map();
  const listeners = [];
  activate({
    settings: {},
    addStyle() {},
    markdown: {
      registerInlineSerializer() {},
      registerRenderHook(surface, hook) {
        assert.equal(hooks.has(surface), false);
        hooks.set(surface, hook);
        return () => hooks.delete(surface);
      },
    },
    onSettingsChange(listener) { listeners.push(listener); },
  });
  const update = (settings) => listeners.forEach((listener) => listener(settings));
  assert.deepEqual([...hooks.keys()], ['reading', 'live-preview']);
  update({ 'live-preview-definitions': false });
  assert.deepEqual([...hooks.keys()], ['reading']);
  update({ 'reading-definitions': false, 'live-preview-definitions': true });
  assert.deepEqual([...hooks.keys()], ['live-preview']);
});

test('denying project index access leaves explicit definition hooks available', () => {
  const surfaces = [];
  activate({
    document: { createElement() {} },
    settings: { 'automatic-glossary-links': true },
    addStyle() {},
    notes: { watchIndex() { throw new Error('This operation needs vault:read in the current project.'); } },
    markdown: {
      registerInlineSerializer() {},
      registerRenderHook(surface) { surfaces.push(surface); },
    },
  });
  assert.deepEqual(surfaces, ['reading', 'live-preview']);
});

test('a glossary reference wraps exactly one wiki link', () => {
  assert.equal(isReference('[[/Reference/Web#Cache|caches]]'), true);
  assert.equal(isReference('[[#Cache]]'), true);
  assert.equal(isReference('![[/Reference/Web#Cache]]'), false);
  assert.equal(isReference('[[#Cache]] [[#HTTP]]'), false);
  assert.equal(isReference('[Cache](/Glossary.md#Cache)'), false);
});

test('resolves project-root paths and same-note headings', () => {
  assert.deepEqual(glossaryTarget('/Reference/Web Terms#Caf%C3%A9', 'Notes/Home.md'), {
    path: 'Reference/Web Terms.md', heading: 'Café',
  });
  assert.deepEqual(glossaryTarget('/Reference/Web.MD#100%', 'Notes/Home.md'), {
    path: 'Reference/Web.MD', heading: '100%',
  });
  assert.deepEqual(glossaryTarget('#Cache', 'Notes/Home.md'), {
    path: 'Notes/Home.md', heading: 'Cache',
  });
  for (const invalid of ['/Glossary', '/Glossary#', '/Glossary#^cache', '//host/Glossary#A',
    '/Reference/../Outside#A', '/C:/Windows/Glossary#A', 'https://example.com/notes#A',
    'Glossary#A']) {
    assert.equal(glossaryTarget(invalid, 'Notes/Home.md'), null, invalid);
  }
});

test('extracts the first paragraph under a real Markdown heading', () => {
  const source = `\uFEFF---
title: Web terms
description: |
  ## Café cache
  Ignored metadata.
---
# Web terms

\`\`\`md
## Café cache
Ignored example.
\`\`\`

## **Café cache** ##

A **stored response** for [[/Reference/Web#HTTP|HTTP]]
with a [freshness rule](Rules.md) and \`Age\`.

Another paragraph.

## Proxy

An intermediary.
`.replaceAll('\n', '\r\n');
  assert.equal(findDefinition(source, 'café-cache'), 'A stored response for HTTP with a freshness rule and Age.');
  assert.equal(findDefinition(source, 'Proxy'), 'An intermediary.');
  assert.equal(findDefinition(source, 'Missing'), null);
});

test('handles Setext headings and stops at the next entry', () => {
  assert.equal(findDefinition('Cache\n=====\n\n## Proxy\n\nAn intermediary.\n', 'Cache'), null);
  assert.equal(findDefinition('Cache\n=====\n\nA saved copy.\n', 'CACHE'), 'A saved copy.');
});
