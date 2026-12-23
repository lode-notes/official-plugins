import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { aiExcerpt } from './src/ai-context.ts';
import { mcpConfig } from './src/mcp-config.ts';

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
  assert.equal(aiExcerpt(source, 'find this match').indexOf('Find This Match'), 402);
});

test('AI excerpts find Unicode case variants matched by project search', () => {
  const source = 'x'.repeat(2000) + ' ΟΣ ' + 'x'.repeat(2500) + ' οσ';
  assert.match(aiExcerpt(source, 'οσ'), /ΟΣ/);
});

test('MCP configurations include the active URL and bearer token in each client format', () => {
  const url = 'http://127.0.0.1:43123/mcp';
  const token = 'current-token';
  const lode = { type: 'http', url, headers: { Authorization: `Bearer ${token}` } };
  assert.deepEqual(JSON.parse(mcpConfig('json', url, token)), { mcpServers: { lode } });
  assert.deepEqual(JSON.parse(mcpConfig('vscode', url, token)), { servers: { lode } });
  assert.equal(mcpConfig('codex', url, token),
    `[mcp_servers.lode]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${token}" }\n`);
});
