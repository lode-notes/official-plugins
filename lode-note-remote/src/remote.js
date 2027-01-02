// Only existing UTF-8 files on github.com are supported. A blob SHA guards every write.
const maxBytes = 512 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function t(source, values = {}) {
  const locale = globalThis.document?.documentElement.lang || 'en';
  const catalog = locales[locale] ?? locales[locale.split('-')[0]];
  return (catalog?.[source] ?? source).replace(/\{(\w+)\}/g, (match, key) => String(values[key] ?? match));
}
function target(repository, branch, path) {
  repository = repository.trim(); branch = branch.trim(); path = path.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || repository.split('/').some(s => s === '.' || s === '..') ||
      !branch || /[\x00-\x20\x7f~^:?*\[\\]/.test(branch) || !path || !/\.md$/i.test(path) ||
      path.split('/').some(s => !s || s === '.' || s === '..') || /[\x00-\x1f\x7f\\]/.test(path)) {
    throw new Error(t('Enter a repository, branch, and Markdown file path.'));
  }
  const url = 'https://api.github.com/repos/' + repository.split('/').map(encodeURIComponent).join('/') +
    '/contents/' + path.split('/').map(encodeURIComponent).join('/');
  return { repository, branch, path, url };
}
function encode(markdown) {
  const bytes = encoder.encode(markdown);
  if (bytes.length > maxBytes) throw new Error(t('The note exceeds 512 KiB.'));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
function decode(content) {
  if (typeof content !== 'string' || content.length > maxBytes * 2) throw new Error(t('The remote is not a supported Markdown file.'));
  try {
    const bytes = Uint8Array.from(atob(content.replace(/\s/g, '')), c => c.charCodeAt(0));
    if (bytes.length > maxBytes) throw new Error();
    return decoder.decode(bytes);
  } catch { throw new Error(t('The remote is not a supported Markdown file.')); }
}
async function digest(text) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))), n => n.toString(16).padStart(2, '0')).join('');
}
async function request(destination, token, signal, change) {
  const url = new URL(destination.url);
  if (!change) url.searchParams.set('ref', destination.branch);
  const headers = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token };
  if (change) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(url, {
      method: change ? 'PUT' : 'GET', headers, credentials: 'omit', redirect: 'error', cache: 'no-store',
      body: change ? JSON.stringify({ message: 'Update note', content: encode(change.markdown), sha: change.sha, branch: destination.branch }) : undefined,
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    });
  } catch { throw new Error(t('Could not connect to GitHub.')); }
  if (!response.ok) throw new Error(t('GitHub request failed ({status}).', { status: response.status }));
  if (change) return;
  const file = await response.json().catch(() => null);
  if (!file || file.type !== 'file' || file.encoding !== 'base64' || !/^[a-f0-9]{40}$/.test(file.sha) ||
      !Number.isInteger(file.size) || file.size < 0 || file.size > maxBytes) {
    throw new Error(t('The remote is not a supported Markdown file.'));
  }
  const markdown = decode(file.content);
  if (encoder.encode(markdown).length !== file.size) throw new Error(t('The remote is not a supported Markdown file.'));
  return { sha: file.sha, markdown };
}
function direction(local, remote, base) {
  if (local === remote) return 'equal';
  if (base && remote === base) return 'push';
  if (base && local === base) return 'pull';
  return 'conflict';
}
