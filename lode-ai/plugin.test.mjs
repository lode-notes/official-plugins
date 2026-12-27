import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { aiExcerpt, aiReplyParts } from './src/ai-context.ts';

test('all advertised commands open the scoped AI dialog without requiring project read access', async () => {
  const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.permissions, ['ai:ask', 'app:trusted']);
  const sandbox = {};
  runInNewContext(await readFile(new URL('./plugin.js', import.meta.url), 'utf8'), sandbox);
  const commands = sandbox.LodePlugin.default.commands;
  assert.deepEqual(Object.keys(commands), manifest.commands.map(({ id }) => id));
  const scopes = { ask: 'auto', 'ask-selection': 'selection', 'ask-note': 'note', 'ask-project': 'project-search' };
  for (const [id, scope] of Object.entries(scopes)) {
    const calls = [];
    await commands[id]({ ai: { open: async (...args) => { calls.push(args); } } });
    assert.deepEqual(calls, [[scope]]);
  }
});

test('AI excerpts keep the original match when lowercasing expands preceding text', () => {
  const source = 'İ'.repeat(2000) + ' Find This Match ' + 'x'.repeat(3000);
  const { markdown, passage } = aiExcerpt(source, 'find this match');
  assert.equal(markdown.indexOf('Find This Match'), 402);
  assert.equal(source.slice(passage.from, passage.from + passage.length), 'Find This Match');
  assert.equal(passage.anchor.indexOf('Find This Match'), passage.anchorOffset);
});

test('AI excerpts find Unicode case variants matched by project search', () => {
  const source = 'x'.repeat(2000) + ' ΟΣ ' + 'x'.repeat(2500) + ' οσ';
  assert.match(aiExcerpt(source, 'οσ').markdown, /ΟΣ/);
});

test('reply markers resolve only against the sources sent with that reply', () => {
  const source = { label: 'Meeting notes' };
  const answer = 'One [1], missing [2], again [1]. [[1]] [1](https://example.com)';
  const parts = aiReplyParts(answer, [source]);
  assert.equal(parts.map(({ text }) => text).join(''), answer);
  assert.deepEqual(parts.flatMap((part) => part.source ? [part.source] : []), [source, source]);
  assert.equal(aiReplyParts(answer, []).some((part) => part.source), false);
});
