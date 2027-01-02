import { readFile, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Marked } from 'marked';

const help = `Usage: node lode-cli.mjs <command> [options]

  connect                         Open a session to approve and remember in Lode
  search <text>                   Search saved notes; --folder, --limit, --keyword-only
  query <properties|tasks|changes> [filters-json]
                                  Run a structured query; accepts --filters <json-file>
  read <path>                     Render saved Markdown as HTML; --raw returns Markdown
  export <search|query|read> ... --output <file|->
                                  Create a new file, or use - for stdout

  --config <file>                 Defaults to LODE_CLI_CONFIG or ~/.lode-cli.json
  --json | --text                 Override the configuration's output format
  --help                          Show this help
`;

const options = {
  help: { type: 'boolean', short: 'h' }, config: { type: 'string' },
  json: { type: 'boolean' }, text: { type: 'boolean' }, output: { type: 'string' },
  folder: { type: 'string' }, limit: { type: 'string' }, 'keyword-only': { type: 'boolean' },
  filters: { type: 'string' }, raw: { type: 'boolean' },
};
const commands = {
  connect: [], search: ['folder', 'limit', 'keyword-only'],
  query: ['filters'], read: ['raw'],
};
const queries = { properties: 'query_properties', tasks: 'query_tasks', changes: 'what_changed' };
const common = ['config', 'json', 'text'];

function object(value, label) {
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed;
}

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const markdown = new Marked({
  renderer: {
    html: ({ text }) => escapeHtml(text),
    image: ({ text }) => escapeHtml(text),
    link(token) {
      // HTML output is portable: no active URL schemes or automatic image requests.
      const label = this.parser.parseInline(token.tokens);
      try {
        const url = new URL(token.href, 'https://localhost/');
        if (['https:', 'http:', 'mailto:'].includes(url.protocol)) {
          const href = escapeHtml(token.href).replaceAll('"', '&quot;');
          const title = token.title ? ` title="${escapeHtml(token.title).replaceAll('"', '&quot;')}"` : '';
          return `<a href="${href}"${title}>${label}</a>`;
        }
      } catch { /* Render malformed links as their label. */ }
      return label;
    },
  },
});

function renderNote(source) {
  const body = source.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m, (match, offset) =>
    offset === 0 ? '' : match);
  return markdown.parse(body);
}

function createClient(config) {
  const url = new URL(config.url);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
      url.pathname !== '/mcp' || url.search || url.hash || url.username || url.password) {
    throw new Error('Use the loopback MCP URL copied from Lode.');
  }
  if (typeof config.token !== 'string' || !/^[A-Za-z0-9._~-]+$/.test(config.token)) {
    throw new Error('Use the token from the configuration copied from Lode.');
  }
  const headers = {
    Authorization: `Bearer ${config.token}`,
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json',
  };
  let id = 0;

  function request(method, body, timeout = 60_000) {
    // Use a direct connection even when Node is configured to use a proxy.
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(url, {
        method, headers, agent: false, signal: AbortSignal.timeout(timeout),
      }, async (response) => {
        try {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            response.resume();
            throw new Error(`Lode MCP returned HTTP ${response.statusCode}. Check the active share and configuration.`);
          }
          response.setEncoding('utf8');
          let text = '';
          for await (const chunk of response) text += chunk;
          resolve({ headers: response.headers, text });
        } catch (error) {
          reject(error);
        }
      });
      outgoing.on('error', reject);
      outgoing.end(body && JSON.stringify(body));
    });
  }

  async function rpc(method, params) {
    const response = await request('POST', { jsonrpc: '2.0', id: ++id, method, params });
    const reply = JSON.parse(response.text);
    if (reply.error) throw new Error(reply.error.message);
    return { response, result: reply.result };
  }

  return {
    async open() {
      const { response, result } = await rpc('initialize', {
        protocolVersion: '2025-11-25', capabilities: {},
        clientInfo: { name: 'Lode CLI', version: '1' },
      });
      const session = response.headers['mcp-session-id'];
      if (!session || !result?.protocolVersion) throw new Error('Lode did not establish an MCP session.');
      headers['Mcp-Session-Id'] = session;
      headers['Mcp-Protocol-Version'] = result.protocolVersion;
      await request('POST', { jsonrpc: '2.0', method: 'notifications/initialized' });
    },
    async call(name, args) {
      const { result } = await rpc('tools/call', { name, arguments: args });
      const text = result?.content?.find((item) => item.type === 'text')?.text;
      if (result?.isError) throw new Error(text || 'Lode rejected the tool call.');
      if (typeof text !== 'string') throw new Error('Lode returned no tool result.');
      return text;
    },
    async close() {
      if (headers['Mcp-Session-Id']) await request('DELETE', undefined, 1500);
    },
  };
}

const singleLine = (text) => String(text ?? '').replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ');

function formatResult(result, json) {
  if (json) return JSON.stringify(result, null, 2) + '\n';
  if (Object.hasOwn(result, 'content')) return result.content;
  if (result.nextCursor != null) console.error(`Next cursor: ${result.nextCursor}`);
  if (result.truncated || result.incomplete) console.error('Lode reported partial results.');
  if (result.checkpoint) console.error(`Checkpoint: ${result.checkpoint}`);
  if (result.semanticDiagnostic) console.error(singleLine(result.semanticDiagnostic));
  if (result.connected) return 'Connected. Choose Remember next to Lode CLI in Approved connections.\n';
  const rows = result.matches ?? result.notes ?? result.tasks ?? result.changes;
  if (!Array.isArray(rows)) throw new Error('Lode returned an unexpected result.');
  return rows.map((row) => {
    const location = row.line ? `${row.path}:${row.line}` : row.path;
    const detail = row.preview ?? row.excerpt ?? row.text ?? (row.properties && JSON.stringify(row.properties));
    return (detail == null ? singleLine(location) : `${singleLine(location)}\t${singleLine(detail)}`) + '\n';
  }).join('');
}

async function main() {
  const { values, positionals } = parseArgs({ options, allowPositionals: true });
  let [command, ...args] = positionals;
  if (values.help || !command) return process.stdout.write(help);
  const exporting = command === 'export';
  if (exporting) [command, ...args] = args;
  if (!Object.hasOwn(commands, command) || (exporting && command === 'connect')) {
    throw new Error('Choose connect, search, query, read, or export. See --help.');
  }
  for (const option of Object.keys(values)) {
    if (![...common, ...commands[command], ...(exporting ? ['output'] : [])].includes(option)) {
      throw new Error(`--${option} is not an option for this command.`);
    }
  }
  if (exporting && !values.output) throw new Error('Export requires --output <file|->.');
  if (values.json && values.text) throw new Error('Choose either --json or --text.');
  const [input, filters] = args;
  let tool;
  let parameters;
  if (command === 'connect') {
    if (args.length) throw new Error('Connect takes no arguments.');
  } else if (command === 'search') {
    if (args.length !== 1 || !input.trim()) throw new Error('Search takes one quoted search string.');
    tool = 'search_notes';
    parameters = { query: input, folder: values.folder, keyword_only: values['keyword-only'] };
    if (values.limit !== undefined) {
      if (!/^(?:[1-9]|1\d|2[0-5])$/.test(values.limit)) throw new Error('Search limit must be 1–25.');
      parameters.limit = Number(values.limit);
    }
  } else if (command === 'query') {
    if (!Object.hasOwn(queries, input) || args.length > 2 || (filters !== undefined && values.filters)) {
      throw new Error('Choose query properties, tasks, or changes, with one JSON object or --filters <file>.');
    }
    tool = queries[input];
    parameters = object(values.filters ? await readFile(values.filters, 'utf8') : filters ?? '{}', 'Query filters');
  } else {
    if (args.length !== 1 || !input.trim()) throw new Error('Read takes one project-relative Markdown path.');
    tool = 'read_note';
    parameters = { path: input, include_revision: true };
  }

  const configPath = values.config ?? process.env.LODE_CLI_CONFIG ?? join(homedir(), '.lode-cli.json');
  const config = object((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, ''), 'Configuration');
  if (config.format !== undefined && !['text', 'json'].includes(config.format)) {
    throw new Error('Configuration format must be text or json.');
  }
  const json = values.json || (!values.text && config.format === 'json');
  const client = createClient(config);
  let keepSession = false;
  let result;
  try {
    if (command === 'connect') console.error('Approve Lode CLI in Lode if prompted.');
    await client.open();
    if (tool) {
      result = object(await client.call(tool, parameters), 'Lode result');
      if (command === 'read') {
        const format = values.raw ? 'markdown' : 'html';
        result = { path: input, revision: result.revision, format,
          content: values.raw ? result.markdown : renderNote(result.markdown) };
      }
    } else {
      keepSession = true;
      result = { connected: true };
    }
  } finally {
    if (!keepSession) await client.close().catch(() => {});
  }
  const output = formatResult(result, json);
  if (exporting && values.output !== '-') await writeFile(values.output, output, { flag: 'wx' });
  else process.stdout.write(output);
}

await main().catch((error) => {
  console.error(`lode-cli: ${error.message}${error.cause?.code ? ` (${error.cause.code})` : ''}`);
  process.exitCode = 1;
});
