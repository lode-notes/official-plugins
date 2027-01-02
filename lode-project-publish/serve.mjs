import { open } from 'node:fs/promises';
import { createServer } from 'node:http';

const [, , snapshotPath, port = '3000'] = process.argv;
if (!snapshotPath || !/^\d{1,5}$/.test(port) || Number(port) > 65535) process.exit(2);

const types = new Map([
  ['html', 'text/html; charset=utf-8'], ['css', 'text/css; charset=utf-8'],
  ['js', 'text/javascript; charset=utf-8'], ['png', 'image/png'], ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp'], ['avif', 'image/avif'],
  ['bmp', 'image/bmp'], ['preview-revision', 'text/plain; charset=utf-8'],
]);
const maxBytes = 66 * 1024 * 1024;
let cached;
let loading;

async function readSnapshot() {
  const file = await open(snapshotPath, 'r');
  try {
    const stats = await file.stat({ bigint: true });
    if (!stats.isFile() || stats.size > maxBytes) throw new Error();
    const stamp = [stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs].join(':');
    if (cached?.stamp === stamp) return cached.files;
    const bytes = Buffer.alloc(Number(stats.size));
    const { bytesRead } = await file.read({ buffer: bytes, length: bytes.length, position: 0 });
    const line = bytes.indexOf(10);
    if (bytesRead !== bytes.length || line < 0 || line > 2 * 1024 * 1024) throw new Error();
    const files = new Map();
    let offset = line + 1;
    for (const [path, length] of JSON.parse(bytes.toString('utf8', 0, line))) {
      if (typeof path !== 'string' || !Number.isSafeInteger(length) || length < 0 ||
        length > bytes.length - offset || files.has(path)) throw new Error();
      const type = types.get(path.split('.').at(-1)?.toLowerCase());
      if (!type || !/^(?:(?:notes|images)\/)?[\w.-]+$/.test(path)) throw new Error();
      files.set(path, { type, body: bytes.subarray(offset, offset + length) });
      offset += length;
    }
    if (offset !== bytes.length || !files.has('index.html')) throw new Error();
    cached = { stamp, files };
    return files;
  } finally {
    await file.close();
  }
}

const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    loading ??= readSnapshot().finally(() => { loading = undefined; });
    const files = await loading;
    const path = request.url?.split('?', 1)[0];
    const entry = path?.startsWith('/') && files.get(path === '/' ? 'index.html' : path.slice(1));
    if (!entry) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': entry.type, 'Content-Length': entry.body.length });
    response.end(request.method === 'HEAD' ? undefined : entry.body);
  } catch {
    response.writeHead(503).end();
  }
});
server.maxConnections = 64;
server.listen(Number(port), '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/`));
