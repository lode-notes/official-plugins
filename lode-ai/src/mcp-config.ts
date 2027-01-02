export type McpConfigFormat = 'json' | 'vscode' | 'codex' | 'cli-text' | 'cli-json';

export function mcpConfig(format: McpConfigFormat, url: string, token: string) {
  if (format === 'cli-text' || format === 'cli-json') {
    return JSON.stringify({ url, token, format: format.slice(4) }, null, 2);
  }
  const authorization = `Bearer ${token}`;
  if (format === 'codex') {
    return `[mcp_servers.lode]\nurl = ${JSON.stringify(url)}\nhttp_headers = { Authorization = ${JSON.stringify(authorization)} }\n`;
  }
  const key = format === 'vscode' ? 'servers' : 'mcpServers';
  return JSON.stringify({ [key]: { lode: { type: 'http', url, headers: { Authorization: authorization } } } }, null, 2);
}
