import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { mcpConfig } from './src/mcp-config.ts';

const script = process.env.LODE_TEST_CLI ?? fileURLToPath(new URL('./cli.mjs', import.meta.url));
const run = promisify(execFile);
const markdown = '---\nstatus: ready\n---\n# Snow 雪\n\n**Bold** [note](Other.md) ![alt](https://example.com/photo)\n\n<em>raw</em>\n';

test('CLI scripts use the approved MCP lifecycle and preserve stdout and exports', async (t) => {
  const calls = [];
  const results = {
    search_notes: { matches: [{ path: 'Shared/Snow.md', line: 5, excerpt: 'Bold' }], truncated: false },
    query_tasks: { tasks: [{ path: 'Shared/Snow.md', line: 7, text: 'Review' }], nextCursor: 'page-2' },
    read_note: { markdown, revision: 'rev' },
  };
  const server = createServer(async (request, response) => {
    if (request.url !== '/mcp' || request.headers.authorization !== 'Bearer test-token') {
      return response.writeHead(401).end();
    }
    if (request.method === 'DELETE') {
      calls.push('close');
      return response.writeHead(204).end();
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const message = JSON.parse(Buffer.concat(chunks));
    calls.push(message.method);
    const headers = { 'Content-Type': 'application/json' };
    let result;
    if (message.method === 'initialize') {
      headers['Mcp-Session-Id'] = 'session';
      result = { protocolVersion: '2025-11-25' };
    } else if (request.headers['mcp-session-id'] !== 'session' ||
        request.headers['mcp-protocol-version'] !== '2025-11-25') {
      return response.writeHead(400).end();
    } else if (message.method === 'notifications/initialized') {
      return response.writeHead(202).end();
    } else {
      const { name, arguments: args } = message.params;
      calls.push({ name, args });
      const denied = args.path === 'Private.md';
      result = { isError: denied, content: [{ type: 'text',
        text: denied ? 'Outside the share.' : JSON.stringify(results[name]) }] };
    }
    response.writeHead(200, headers).end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const dir = await mkdtemp(join(tmpdir(), 'lode-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = join(dir, 'config.json');
  await writeFile(config, mcpConfig('cli-json', `http://127.0.0.1:${server.address().port}/mcp`, 'test-token'));
  const cli = (...args) => run(process.execPath, [script, '--config', config, ...args]);

  const search = await cli('search', 'snow budget', '--folder', 'Shared', '--limit', '4', '--keyword-only');
  assert.deepEqual(JSON.parse(search.stdout), results.search_notes);
  assert.equal(search.stderr, '');
  assert.deepEqual(calls.splice(0), ['initialize', 'notifications/initialized', 'tools/call',
    { name: 'search_notes', args: { query: 'snow budget', folder: 'Shared', limit: 4, keyword_only: true } }, 'close']);

  const query = await cli('query', 'tasks', '{"owner":"Ada","limit":1}', '--text');
  assert.equal(query.stdout, 'Shared/Snow.md:7\tReview\n');
  assert.match(query.stderr, /Next cursor: page-2/);
  assert.ok(calls.some(({ name, args }) => name === 'query_tasks' && args.owner === 'Ada' && args.limit === 1));

  const { stdout } = await cli('read', 'Shared/Snow.md', '--json');
  const note = JSON.parse(stdout);
  assert.equal(note.revision, 'rev');
  assert.equal(note.format, 'html');
  assert.match(note.content, /<h1>Snow 雪<\/h1>/);
  assert.match(note.content, /<strong>Bold<\/strong> <a href="Other.md">note<\/a> alt/);
  assert.match(note.content, /&lt;em&gt;raw&lt;\/em&gt;/);
  assert.doesNotMatch(note.content, /status: ready|<img/);

  const output = join(dir, 'saved.md');
  assert.equal((await cli('export', 'read', 'Shared/Snow.md', '--raw', '--text', '--output', output)).stdout, '');
  assert.equal(await readFile(output, 'utf8'), markdown);
  await assert.rejects(cli('export', 'read', 'Shared/Snow.md', '--output', output), /EEXIST/);
  assert.equal(await readFile(output, 'utf8'), markdown);
  await assert.rejects(cli('read', 'Private.md'), { code: 1, stdout: '', stderr: /Outside the share/ });
  assert.equal(calls.at(-1), 'close');

  calls.length = 0;
  assert.deepEqual(JSON.parse((await cli('connect')).stdout), { connected: true });
  assert.deepEqual(calls, ['initialize', 'notifications/initialized']);
});
