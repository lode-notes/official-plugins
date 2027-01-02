import { timingSafeEqual } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { maxNoteBytes, openProject, RequestError, revision } from './project.mjs';
import { localeCode, translator } from './i18n.js';

const shell = new Map([
  ['/', ['web/index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['web/app.js', 'text/javascript; charset=utf-8']],
  ['/store.js', ['web/store.js', 'text/javascript; charset=utf-8']],
  ['/i18n.js', ['i18n.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['web/style.css', 'text/css; charset=utf-8']],
  ['/app.webmanifest', ['web/app.webmanifest', 'application/manifest+json']],
  ['/icon.svg', ['web/icon.svg', 'image/svg+xml']],
]);
for (const file of readdirSync(new URL('locales/', import.meta.url)).sort()) {
  if (file.endsWith('.json')) shell.set(`/locales/${file}`, [`locales/${file}`, 'application/json']);
}
const worker = readFileSync(new URL('web/sw.js', import.meta.url), 'utf8');
const assets = new Map([...shell].map(([url, [file, type]]) => [
  url, [readFileSync(new URL(file, import.meta.url)), type],
]));
const language = localeCode(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG);
const dictionary = assets.get(`/locales/${language}.json`)?.[0];
const t = translator(dictionary ? JSON.parse(dictionary.toString('utf8')) : {});
const cacheVersion = revision([...assets.values()].map(([body]) => revision(body)).join('') + worker);
assets.set('/sw.js', [
  worker.replace('CACHE_VERSION', JSON.stringify(cacheVersion)).replace('SHELL_PATHS', JSON.stringify([...shell.keys()])),
  'text/javascript; charset=utf-8',
]);

async function bodyJson(request) {
  const limit = maxNoteBytes * 6 + 8192;
  if (request.headers['content-type'] !== 'application/json') throw new RequestError(415);
  if (Number(request.headers['content-length']) > limit) throw new RequestError(413);
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new RequestError(413);
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Invalid JSON and non-object bodies have the same response.
  }
  throw new RequestError(400);
}

export function browserServer({ folder, address, password, projectKey }) {
  const origin = URL.parse(address);
  if (!origin || origin.href !== `${origin.origin}/` || (origin.protocol !== 'https:' &&
    !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname)))) {
    throw new Error(t('Set LODE_WEB_ORIGIN to an HTTPS origin or an HTTP localhost origin.'));
  }
  if (!/^[\x21-\x7e]{24,128}$/.test(password ?? '') || !/^[\w-]{16,128}$/.test(projectKey ?? '')) {
    throw new Error(t('Set a random LODE_WEB_PASSWORD and a stable LODE_WEB_PROJECT_KEY.'));
  }
  if (!folder) throw new Error(t('Pass the path to a project folder when starting the server.'));
  const project = openProject(folder, t);
  const id = revision(`${projectKey}\0${project.root}`);
  const expectedAuth = Buffer.from(revision(`Basic ${Buffer.from(`lode:${password}`).toString('base64')}`), 'hex');
  return createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy',
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const json = (status, value) => {
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    };
    try {
      if (request.headers.host !== origin.host) return json(421, {});
      if (!timingSafeEqual(Buffer.from(revision(request.headers.authorization ?? ''), 'hex'), expectedAuth)) {
        response.setHeader('WWW-Authenticate', 'Basic realm="Lode Browser Editor", charset="UTF-8"');
        return json(401, {});
      }
      const url = new URL(request.url, origin);
      if (!request.url.startsWith('/') || url.origin !== origin.origin) throw new RequestError(400);
      const path = url.searchParams.get('path');
      if (request.method === 'GET') {
        if (url.pathname === '/api/project') return json(200, { id, paths: project.list() });
        if (url.pathname === '/api/note') {
          if (url.searchParams.get('project') !== id) throw new RequestError(412);
          return json(200, project.read(path));
        }
        const asset = assets.get(url.pathname);
        if (!asset) throw new RequestError(404);
        return response.writeHead(200, { 'Content-Type': asset[1] }).end(asset[0]);
      }
      if (request.method === 'PUT' && url.pathname === '/api/note') {
        if (request.headers.origin !== origin.origin) throw new RequestError(403);
        if (url.searchParams.get('project') !== id) throw new RequestError(412);
        const { base, text } = await bodyJson(request);
        const result = project.write(path, base, text);
        return json(result.note ? 200 : 409, result);
      }
      throw new RequestError(405);
    } catch (error) {
      if (!(error instanceof RequestError)) console.error(error);
      if (!response.destroyed) json(error.status ?? 500, {});
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.LODE_WEB_PORT ?? 4195);
  browserServer({
    folder: process.argv[2],
    address: process.env.LODE_WEB_ORIGIN ?? `http://127.0.0.1:${port}`,
    password: process.env.LODE_WEB_PASSWORD,
    projectKey: process.env.LODE_WEB_PROJECT_KEY,
  }).listen(port, '127.0.0.1', () => console.log(t('Lode Browser Editor is listening on {address}.', {
    address: `127.0.0.1:${port}`,
  })));
}
