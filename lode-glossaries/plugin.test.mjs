import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findDefinition, glossaryTarget, isReference } from './src/glossary.js';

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
