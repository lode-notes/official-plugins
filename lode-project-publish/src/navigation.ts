import { t } from './translate.js';
interface MenuItem {
  label: string;
  target?: string;
  children: MenuItem[];
}

const relativePath = (path: string) => !/[:\\\x00-\x1f]/.test(path) &&
  path.split('/').every((part) => part && part !== '.' && part !== '..');
const notePath = (path: string) => relativePath(path) && /\.md$/i.test(path);
const external = (target: string) => /^https?:\/\//i.test(target);

export function parseSidebar(text: string) {
  const menus = new Map<string, MenuItem[]>([['', []]]);
  let levels = [menus.get('')!];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const entry = line.trim();
    if (!entry) continue;
    const fail = (reason: string): never => { throw new Error(t('Sidebar line {line}: {reason}', { line: index + 1, reason })); };
    if (line.startsWith('@ ')) {
      const folder = entry.slice(2).trim();
      if (!folder.endsWith('/') || !relativePath(folder.slice(0, -1))) fail(t('Enter a project folder ending in /.'));
      if (menus.has(folder)) fail(t('That folder already has an override.'));
      const menu: MenuItem[] = [];
      menus.set(folder, menu);
      levels = [menu];
      continue;
    }
    const indent = line.match(/^\s*/)![0];
    const level = indent.length / 2;
    if (/[^ ]/.test(indent) || !Number.isInteger(level) || level >= levels.length || level > 8) {
      fail(t('Use two spaces per level, up to eight levels deep, under a previous item.'));
    }
    const separator = entry.indexOf('|');
    const label = (separator < 0 ? entry : entry.slice(0, separator)).trim();
    const target = separator < 0 ? undefined : entry.slice(separator + 1).trim();
    if (!label) fail(t('Enter a label.'));
    if (target !== undefined && !notePath(target)) {
      if (!external(target)) fail(t('Use a project-relative .md path or an https:// or http:// URL.'));
      try { new URL(target); } catch { fail(t('Enter a valid external URL.')); }
    }
    const children: MenuItem[] = [];
    levels[level].push({ label, target, children });
    levels.length = level + 1;
    levels.push(children);
  }
  return menus;
}

export function parseRedirects(text: string) {
  const redirects = new Map<string, string>();
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const separator = line.indexOf('|');
    const url = separator < 0 ? '' : line.slice(0, separator).trim();
    const target = line.slice(separator + 1).trim();
    if (!/^notes\/[a-z0-9][a-z0-9-]{0,94}\.html$/.test(url) ||
        /^notes\/(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.html$/.test(url) || !notePath(target)) {
      throw new Error(t('Old URL line {line}: use notes/old-url.html | Folder/Note.md.', { line: index + 1 }));
    }
    if (redirects.has(url)) throw new Error(t('Old URL line {line}: “{url}” is already listed.', { line: index + 1, url }));
    redirects.set(url, target);
  }
  return redirects;
}

export function prepareSidebar(text: string, urls: ReadonlyMap<string, string>, warnings: Set<string>) {
  function resolve(items: MenuItem[]): MenuItem[] {
    return items.flatMap(({ label, target, children }) => {
      const url = target && (external(target) ? target : urls.get(target));
      if (target && !url) {
        warnings.add(t('Sidebar link to “{path}” was skipped because that note is not published.', { path: target }));
        return [];
      }
      return [{ label, target: url, children: resolve(children) }];
    });
  }
  return new Map([...parseSidebar(text)].map(([folder, menu]) => [folder, resolve(menu)]));
}

export function renderSidebar(menus: ReadonlyMap<string, MenuItem[]>, path: string, currentUrl: string,
  expand: boolean, escape: (text: string) => string, localize: (url: string) => string = (url) => url) {
  let folder = path.slice(0, path.lastIndexOf('/') + 1);
  while (folder && !menus.has(folder)) folder = folder.slice(0, folder.slice(0, -1).lastIndexOf('/') + 1);
  const prefix = path ? '../' : './';
  function render(items: MenuItem[]): { html: string; active: boolean } {
    let active = false;
    const html = items.map(({ label, target, children }) => {
      if (target && !external(target)) target = localize(target);
      const current = target === currentUrl;
      const nested = render(children);
      active ||= current || nested.active;
      const text = escape(label);
      const link = target ? `<a href="${escape(external(target) ? target : prefix + target)}"${current ? ' aria-current="page"' : ''}${external(target) ? ' rel="noreferrer"' : ''}>${text}</a>` : '';
      const submenu = nested.html
        ? `<details${expand || current || nested.active ? ' open' : ''}><summary>${link ? `Submenu<span class="sr-only"> for ${text}</span>` : text}</summary>${nested.html}</details>`
        : '';
      return `<li>${link || (submenu ? '' : `<strong>${text}</strong>`)}${submenu}</li>`;
    }).join('');
    return { html: html ? `<ul>${html}</ul>` : '', active };
  }
  const { html } = render(menus.get(folder) ?? []);
  return html ? `<nav class="site-sidebar" aria-label="${escape(t('Sidebar'))}">${html}</nav>` : '';
}
