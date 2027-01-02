import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { aiHostConnection, aiProviders, aiRequestConnection } from './src/ai-connection.ts';
import { aiExcerpt, aiReplyParts, parseMemory, researchSources, aiContextBytes } from './src/ai-context.ts';
import { approvedNotes, parseEdits } from './src/ai-edits.ts';
import { taskActionContext, taskActionEdit } from './src/ai-actions.ts';
import { splitWorkflow } from './src/ai-workflow.ts';
import { mcpConfig } from './src/mcp-config.ts';

test('web citations open only returned HTTPS pages and respect remaining source budgets', async () => {
  const opened = [];
  const notes = Array.from({ length: 4 }, () => ({ markdown: 'a'.repeat(aiContextBytes / 4 - 1) }));
  const pages = researchSources(['javascript:alert(1)', 'https://user@invalid.test', 'https://source.test/date', 'https://extra.test']
    .map(url => ({ url, content: '😀extra' })), notes, async url => { opened.push(url); });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].markdown, '😀');
  await aiReplyParts('[5]', [...notes, ...pages])[1].source.open();
  assert.deepEqual(opened, ['https://source.test/date']);
});

test('web excerpts use the remaining bytes without splitting Unicode characters', () => {
  const results = [{ url: 'https://example.org', content: 'aé😀z' }];
  for (const [bytes, expected] of [[1, 'a'], [2, 'a'], [3, 'aé'], [7, 'aé😀']]) {
    const notes = [{ markdown: 'x'.repeat(aiContextBytes - bytes) }];
    assert.equal(researchSources(results, notes, async () => {})[0]?.markdown, expected);
  }
});

test('memory fails closed for corrupt or oversized entries', () => {
  assert.deepEqual(parseMemory('{'), []);
  assert.deepEqual(parseMemory(JSON.stringify([false, ' ', '😀'.repeat(101), 'Use bullets'])), ['Use bullets']);
});

test('workflow fences can start on a step and inline code does not hide later steps', () => {
  const example = '```md\n2. Example\n```';
  assert.deepEqual(splitWorkflow(`1. ${example}\n2. Review\n\`\`\`inline\`\`\`\n3. Finish`), {
    preamble: '', steps: [example, 'Review\n```inline```', 'Finish'],
  });
  assert.deepEqual(splitWorkflow('1. Read\r2. Write').steps, ['Read', 'Write']);
});

test('numbered workflow steps retain shared instructions, nested lists, and fenced examples', () => {
  const markdown = [
    'Use the attached notes.', '',
    '1. Summarize the notes.', '   1. Check the decisions.', '```text', '2. This is an example.', '```', '',
    '2) Draft the email.', 'Include next steps.',
  ].join('\r\n');
  assert.deepEqual(splitWorkflow(markdown), {
    preamble: 'Use the attached notes.',
    steps: ['Summarize the notes.\n   1. Check the decisions.\n```text\n2. This is an example.\n```',
      'Draft the email.\nInclude next steps.'],
  });
  const plain = 'Summarize the notes.\n\n- Include decisions.';
  assert.deepEqual(splitWorkflow(plain), { preamble: '', steps: [plain] });
});

test('hosted presets use the same fixed HTTPS endpoint for credentials, models, and chat', () => {
  const endpoints = new Set();
  for (const preset of aiProviders.filter((provider) => 'endpoint' in provider)) {
    const connection = { provider: preset.id, model: ` ${preset.model} `, endpoint: 'https://other.example/v1' };
    const target = aiHostConnection(connection);
    assert.deepEqual(target, { provider: 'custom', endpoint: preset.endpoint });
    assert.equal(new URL(target.endpoint).protocol, 'https:');
    assert.ok(!endpoints.has(target.endpoint));
    endpoints.add(target.endpoint);
    assert.deepEqual(aiRequestConnection(connection), {
      provider: 'custom', model: preset.model, customEndpoint: target.endpoint, localEndpoint: null,
    });
  }
  assert.ok(endpoints.has('https://api.deepseek.com/chat/completions'));
  assert.ok(endpoints.has('https://api.meta.ai/v1'));
});

test('all advertised commands open the scoped AI dialog without requiring project read access', async () => {
  const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.permissions, ['ai:ask', 'app:trusted', 'vault:modify', 'attachments:write']);
  const sandbox = {};
  runInNewContext(await readFile(new URL('./plugin.js', import.meta.url), 'utf8'), sandbox);
  const commands = sandbox.LodePlugin.default.commands;
  assert.deepEqual(Object.keys(commands), manifest.commands.map(({ id }) => id));
  const scopes = { ask: 'auto', 'ask-selection': 'selection', 'ask-note': 'note', 'ask-notes': 'selected-notes', 'ask-project': 'project-search' };
  for (const [id, scope] of Object.entries(scopes)) {
    const calls = [];
    await commands[id]({ ai: { open: async (...args) => { calls.push(args); } } });
    assert.deepEqual(calls, [[scope]]);
  }
});

test('task proposals target a real task and preserve the list prefix and unrelated lines', () => {
  const markdown = '\ufeff---\r\ndata: true\r\n---\r\n\r\n```md\r\n- [ ] Example only\r\n```\r\n\r\n> 1. [ ] Pay invoice 📅 2026-08-07\r\n\r\n- [ ] Pay invoice 📅 2026-08-07';
  const context = taskActionContext(markdown);
  assert.equal(context.items.length, 2);
  assert.ok(!context.markdown.includes('Example only'));
  const result = taskActionEdit(context, { task: 1, text: '[x] Pay invoice 📅 2026-08-08' });
  assert.equal(result.before, '> 1. [ ] Pay invoice 📅 2026-08-07');
  assert.equal(result.after, '> 1. [x] Pay invoice 📅 2026-08-08');
  assert.equal(result.line, 9);
  assert.ok(result.markdown.endsWith('- [ ] Pay invoice 📅 2026-08-07'));
  assert.equal(taskActionEdit(context, { task: 3, text: '[x] Invalid ID' }), undefined);
  assert.equal(taskActionEdit(context, { task: 1, text: '[x] Approved\n- [x] Extra task' }), undefined);
});

test('AI excerpts keep the original match when lowercasing expands preceding text', () => {
  const source = 'İ'.repeat(2000) + ' Find This Match ' + 'x'.repeat(3000);
  const { markdown, passage } = aiExcerpt(source, 'find this match');
  assert.equal(markdown.indexOf('Find This Match'), 402);
  assert.equal(source.slice(passage.from, passage.from + passage.length), 'Find This Match');
  assert.equal(passage.anchor.indexOf('Find This Match'), passage.anchorOffset);
});

test('excerpt highlights use original offsets at both ends of expanded matches', () => {
  for (const [original, query] of [['İz', 'i\u0307z'], ['i\u0307z', 'İz']]) {
    const text = `Before ${original}!`;
    const { passage } = aiExcerpt(text, query);
    assert.equal(text.slice(passage.from, passage.from + passage.length), original);
  }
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

test('model edits cannot split emoji or insert malformed text into notes or tasks', () => {
  const sources = [{ label: 'Note.md', markdown: '📅' }];
  const edit = (before, after) => parseEdits(JSON.stringify([{ note: 1, before, after }]), sources);
  assert.throws(() => edit('\ud83d', ''), /valid set of edits/);
  for (const invalid of ['\udc00', '\ud83d', '\0']) {
    assert.throws(() => edit('📅', invalid), /valid set of edits/);
    assert.equal(taskActionEdit(taskActionContext('- [ ] Check'), { task: 1, text: `[x] Check${invalid}` }), undefined);
  }
  assert.equal(approvedNotes(edit('📅', '✅🎉'))[0].markdown, '✅🎉');
});

test('approved edits keep other Markdown intact and combine cleanly within each note', () => {
  const sources = [{ label: 'First.md', markdown: '\ufeff# Old\r\nTry this first.\r\nRemove me.\r\n' },
    { label: 'Second.md', markdown: 'Second note.' }];
  const edits = parseEdits('```json\n' + JSON.stringify([
    { note: 1, before: '# Old\r\n', after: '# New\n\n' },
    { note: 1, before: 'Try this first.', after: 'Skipped.' },
    { note: 1, before: 'Remove me.\n', after: '' },
    { note: 2, before: 'Second', after: 'Another' },
  ]) + '\n```', sources);
  assert.deepEqual(approvedNotes([edits[0], edits[2], edits[3]]), [
    { path: 'First.md', expected: '# Old\nTry this first.\nRemove me.\n', markdown: '# New\n\nTry this first.\n' },
    { path: 'Second.md', expected: 'Second note.', markdown: 'Another note.' },
  ]);
});

test('malformed, out-of-scope, ambiguous, and overlapping edits cannot be applied', () => {
  const sources = [{ label: 'One.md', markdown: 'Same text. Same phrase.' }];
  const edit = { note: 1, before: 'text.', after: 'line.' };
  for (const data of [
    [{ ...edit, note: 2 }], [{ ...edit, path: 'Other.md', note: undefined }],
    [{ ...edit, before: 'missing' }], [{ ...edit, before: 'Same' }], [{ ...edit, before: '' }],
    [edit, { ...edit, before: 'Same text.' }], [edit, edit], [null], [edit, { ...edit, after: null }],
  ]) {
    assert.throws(() => parseEdits(JSON.stringify(data), sources), /valid set of edits/);
  }
  assert.throws(() => parseEdits('[{"note":1,', sources), /valid set of edits/);
  assert.deepEqual(parseEdits('[]', sources), []);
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
