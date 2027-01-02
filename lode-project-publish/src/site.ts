import { t } from './translate.js';
import type { PublishHost } from './host';
import stylesheet from './site.css?raw';
import searchScript from './search.ts?classic-script';
import type { SearchIndexEntry } from './search';
import { parseRedirects, prepareSidebar, renderSidebar } from './navigation';
import redirectScript from './redirect.js?raw';
import reviewScript from './review-banner.js?raw';
import { reviewDay, reviewSchedule } from '../../shared/note-review.mjs';
import { glossaryMatcher } from '../../shared/glossary-links.mjs';
import { publishLanguages } from './languages';

export interface PublishSource {
  title: string;
  paths: readonly string[];
  host: PublishHost;
  includeImages: boolean;
  includeBacklinks?: boolean;
  includeReviewBanners?: boolean;
  automaticGlossaryLinks?: boolean;
  sidebar?: string;
  redirects?: string;
  expandSubmenus?: boolean;
  defaultLanguage?: string;
  showLanguageSwitcher?: boolean;
  liveQueries?: boolean;
  readNote: (path: string) => Promise<string>;
  signal: AbortSignal;
}

export type PublishOptions = Omit<PublishSource, 'host' | 'readNote' | 'signal'>;

interface Page {
  title: string;
  url: string;
  language: string;
  markdown: string;
  content: HTMLElement;
  anchors: Map<string, string>;
  aliases: string[];
  backlinks: Set<string>;
  glossary: boolean;
  glossaryLinks: boolean;
  review?: ReturnType<typeof reviewSchedule>;
}

const imageExtension = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;

async function route(path: string, fileName: PublishHost['fileName']) {
  const slug = fileName(path).replace(/\.[^.]+$/, '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .slice(0, 48).replace(/^-+|-+$/g, '') || 'file';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path));
  const key = Array.from(new Uint8Array(digest, 0, 10), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${slug}-${key}`;
}

function indexAnchors(content: HTMLElement) {
  const anchors = new Map<string, string>();
  const ids = new Set<string>();
  const headings: { depth: number; slug: string }[] = [];
  for (const element of content.querySelectorAll<HTMLElement>('[data-heading], [data-block]')) {
    const { block, heading } = element.dataset;
    const slug = block ? `^${block}` : heading || 'heading';
    const base = `section-${slug}`;
    let id = base;
    for (let suffix = 2; ids.has(id); suffix++) id = `${base}-${suffix}`;
    ids.add(id);
    element.id = id;
    if (!anchors.has(slug)) anchors.set(slug, element.id);
    if (block) continue;
    const depth = Number(element.dataset.level);
    while (headings.length && headings.at(-1)!.depth >= depth) headings.pop();
    headings.push({ depth, slug });
    for (let start = 0; start < headings.length - 1; start++) {
      const key = headings.slice(start).map((item) => item.slug).join('#');
      if (!anchors.has(key)) anchors.set(key, element.id);
    }
  }
  return anchors;
}

function documentHtml(escape: PublishHost['escape'], title: string, heading: string, body: string, home: boolean, sidebar: string,
  timedReview = false, language = 'en', switcher = '') {
  const prefix = home ? './' : '../';
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<title>${escape(home ? title : `${heading} · ${title}`)}</title>
<link rel="stylesheet" href="${prefix}site.css">
${home ? '<script defer src="./search-index.js"></script><script defer src="./search.js"></script>'
  : timedReview ? '<script defer src="../review-banner.js"></script>' : ''}
</head>
<body>
<a class="skip" href="#main">${escape(t('Skip to content'))}</a>
<header class="site-header"><div><a class="site-name" href="${prefix}index.html">${escape(title)}</a>${home ? '' : `<nav aria-label="${escape(t('Site'))}"><a href="../index.html#search">${escape(t('Search & notes'))}</a></nav>`}${switcher}</div></header>
${sidebar ? `<div class="site-layout">${sidebar}` : ''}
<main id="main" tabindex="-1">${body}</main>
${sidebar ? '</div>' : ''}
</body>
</html>`;
}

function plainText(content: HTMLElement) {
  return (content.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const queryFence = 'pre > code.language-query';

function queryText(content: HTMLElement) {
  const copy = content.cloneNode(true) as HTMLElement;
  for (const code of copy.querySelectorAll(queryFence)) code.parentElement?.remove();
  return plainText(copy);
}

function* publishedGlossary(pages: Map<string, Page>) {
  for (const [path, page] of pages) {
    if (!page.glossary) continue;
    let entry: { term: string; path: string; anchor: string } | undefined;
    for (const element of page.content.children) {
      if (element.matches('h1,h2,h3,h4,h5,h6')) {
        const slug = element.getAttribute('data-heading');
        entry = slug && page.anchors.get(slug) === element.id
          ? { term: plainText(element), path, anchor: element.id } : undefined;
      } else if (entry && element.matches('p') && plainText(element)) {
        yield entry;
        entry = undefined;
      }
    }
  }
}

export async function buildSite({ title, paths, host, includeImages, includeBacklinks = true, includeReviewBanners = true,
  automaticGlossaryLinks = false, sidebar = '', redirects = '', expandSubmenus = false,
  defaultLanguage = '', showLanguageSwitcher = true, liveQueries = false, readNote, signal }: PublishSource) {
  const { render, inspect, textStyle, resolve, attachmentImage, escape, externalUrl,
    fileName, headingId, isMarkdown, linkFragment, noteTitle, parentPath } = host;
  const pages = new Map<string, Page>();
  const excluded: string[] = [];
  const files = new Map<string, string>();
  const images = new Map<string, string>();
  const textStyles = new Map<string, string>();
  const languages = publishLanguages(defaultLanguage);
  const today = reviewDay();
  for (const path of [...new Set(paths)].sort((a, b) => a.localeCompare(b))) {
    signal.throwIfAborted();
    const markdown = (await readNote(path)).replace(/^\uFEFF/, '');
    const { invalid, properties, aliases } = inspect(markdown);
    if (invalid) throw new Error(t('“{path}” has invalid frontmatter. Fix it before exporting this note.', { path }));
    if (properties.some(({ name, data }) => name === 'publish' && data === false)) {
      excluded.push(path);
      continue;
    }
    const language = languages.add(path, properties);
    const content = document.createElement('article');
    content.innerHTML = render(markdown);
    // Published pages load styles from site.css under their existing content security policy.
    for (const span of content.querySelectorAll('span[data-lode-text-style]')) {
      const style = textStyle(span.getAttribute('data-lode-text-style') ?? '');
      span.removeAttribute('data-lode-text-style');
      span.removeAttribute('style');
      if (!style) continue;
      if (!textStyles.has(style)) textStyles.set(style, `lode-text-style-${textStyles.size + 1}`);
      span.classList.add(textStyles.get(style)!);
    }
    for (const span of content.querySelectorAll('span.smallcaps[style="font-variant: small-caps"]')) span.removeAttribute('style');
    const localePrefix = language ? `${language.toLowerCase()}--` : '';
    pages.set(path, {
      title: noteTitle(path), url: `notes/${localePrefix}${await route(path, fileName)}.html`, language, markdown, content,
      anchors: indexAnchors(content), aliases, backlinks: new Set(),
      glossary: properties.some(({ name, data }) => name === 'glossary' && data === true),
      glossaryLinks: !properties.some(({ name, data }) => name === 'glossary-links' && data === false),
      review: includeReviewBanners ? reviewSchedule(properties.find(({ name }) => name === 'review-interval')?.data,
        properties.find(({ name }) => name === 'last-reviewed')?.data, today) : undefined,
    });
  }
  if (!pages.size && !liveQueries) throw new Error(t('Choose at least one note without publish: false.'));

  const urls = new Map([...pages].map(([path, page]) => [path, page.url]));
  const pathsByUrl = new Map([...urls].map(([path, url]) => [url, path]));
  const localizedUrl = (url: string, language: string) => {
    const path = pathsByUrl.get(url);
    return path ? urls.get(languages.preferred(path, language)) ?? url : url;
  };
  const warnings = new Set<string>();
  const menus = prepareSidebar(sidebar, urls, warnings);
  for (const [oldUrl, path] of parseRedirects(redirects)) {
    const page = pages.get(path);
    if (oldUrl === page?.url) continue;
    if (pathsByUrl.has(oldUrl)) throw new Error(t('Old URL “{oldUrl}” is already used by another published note.', { oldUrl }));
    if (!page) {
      warnings.add(t('Old URL “{url}” was skipped because “{path}” is not published.', { url: oldUrl, path }));
      continue;
    }
    const destination = `./${fileName(page.url)}`;
    files.set(oldUrl, `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; base-uri 'none'">
<title>${escape(t('Note moved'))}</title><link rel="canonical" href="${destination}">
<script defer src="../redirect.js"></script>
</head><body><main><h1>${escape(t('Note moved'))}</h1><p>${escape(t('Continue to'))} <a href="${destination}">${escape(page.title)}</a>.</p></main></body></html>`);
  }
  if (files.size) files.set('redirect.js', redirectScript);

  const linkGlossary = automaticGlossaryLinks ? glossaryMatcher(publishedGlossary(pages)) : undefined;
  const searchIndex: SearchIndexEntry[] = [];
  const queryIndex = liveQueries ? [...pages.values()].map((page) => ({
    page, text: (page.title + ' ' + queryText(page.content)).normalize('NFC').toLowerCase(),
  })) : [];
  for (const [path, page] of pages) {
    signal.throwIfAborted();
    const { content } = page;
    if (!page.glossary && page.glossaryLinks) linkGlossary?.(content, ({ path: target, anchor }) => {
      const note = pages.get(target)!;
      const link = document.createElement('a');
      link.setAttribute('href', `./${fileName(note.url)}#${encodeURIComponent(anchor)}`);
      if (includeBacklinks) note.backlinks.add(path);
      return link;
    });
    await host.expand(content, path, (target) => pages.get(target)?.markdown, signal);
    signal.throwIfAborted();
    if (liveQueries) {
      for (const code of content.querySelectorAll(queryFence)) {
        const query = (code.textContent ?? '').trim().normalize('NFC').toLowerCase();
        if (!query) continue;
        const terms = query.split(/\s+/);
        const results = document.createElement('ul');
        results.className = 'note-list';
        for (const { page: match, text } of queryIndex) {
          if (!terms.every((term) => text.includes(term))) continue;
          const item = document.createElement('li');
          const link = document.createElement('a');
          link.href = '../' + match.url;
          link.textContent = match.title;
          item.append(link);
          results.append(item);
          if (results.childElementCount === 100) break;
        }
        const empty = document.createElement('p');
        empty.textContent = t('No matching notes.');
        code.parentElement?.replaceWith(results.childElementCount ? results : empty);
      }
    }

    // Footnotes in transclusions need their own IDs on the host page.
    for (const [index, embed] of [...content.querySelectorAll<HTMLElement>('[data-embed-path]')].entries()) {
      const prefix = `embed-${index + 1}-`;
      for (const element of embed.querySelectorAll<HTMLElement>('[id], a[href^="#"]:not([data-target])')) {
        if (element.closest('[data-embed-path]') !== embed) continue;
        if (element.id) element.id = prefix + element.id;
        const href = element.getAttribute('href');
        if (href) element.setAttribute('href', '#' + prefix + href.slice(1));
      }
    }

    for (const element of content.querySelectorAll<HTMLElement>('[data-target]')) {
      const target = element.dataset.target ?? '';
      const kind = element.dataset.kind;
      const embed = element.closest<HTMLElement>('[data-embed-path]');
      const origin = embed?.dataset.embedPath ?? path;
      let destination = resolve(origin, { target, wiki: kind === 'wiki' || kind === 'wiki-embed', tag: kind === 'tag' ? true : undefined });
      let note = destination ? pages.get(destination) : undefined;
      const isLink = element instanceof HTMLAnchorElement;
      if (isLink && externalUrl(target)) {
        element.href = target;
        element.rel = 'noreferrer';
      } else if (isLink && note && destination) {
        const fragment = linkFragment(target);
        const key = fragment.startsWith('^') ? fragment : fragment.split('#').map(headingId).filter(Boolean).join('#');
        if (page.language && destination !== origin && !embed) {
          const preferred = languages.preferred(destination, page.language);
          const preferredNote = pages.get(preferred)!;
          // Keep a working explicit section link if the translated page lacks that section.
          if (!key || preferredNote.anchors.has(key) || !note.anchors.has(key)) {
            destination = preferred;
            note = preferredNote;
          }
        }
        const anchor = note.anchors.get(key);
        element.setAttribute('href', (destination === path && anchor ? '' : `./${fileName(note.url)}`) +
          (anchor ? `#${encodeURIComponent(anchor)}` : ''));
        if (includeBacklinks && !embed && destination !== path) note.backlinks.add(path);
      } else if (includeImages && destination && !isMarkdown(destination) && imageExtension.test(destination)) {
        let url = images.get(destination);
        if (!url) {
          const extension = imageExtension.exec(destination)![1].toLowerCase();
          url = `images/${await route(destination, fileName)}.${extension}`;
          images.set(destination, url);
        }
        if (isLink) element.setAttribute('href', `../${url}`);
        else {
          const image = attachmentImage(element, destination, `../${url}`);
          image.loading = 'lazy';
          element.replaceWith(image);
        }
      } else {
        const label = document.createElement('span');
        label.className = kind === 'tag' ? 'tag' : 'unavailable';
        label.replaceChildren(...element.childNodes);
        element.replaceWith(label);
      }
      element.removeAttribute('data-target');
      element.removeAttribute('data-kind');
    }
    for (const element of content.querySelectorAll<HTMLElement>('[data-embed-path], [data-embed-label], [data-heading], [data-block]')) {
      for (const name of ['data-embed-path', 'data-embed-label', 'data-heading', 'data-block']) element.removeAttribute(name);
    }
    for (const input of content.querySelectorAll('input')) input.disabled = true;
    searchIndex.push({ title: page.title, url: page.url, folder: parentPath(path), aliases: page.aliases, text: plainText(content) });
  }

  const noteList = (items: Iterable<string>, prefix: string) => [...items].map((path) => {
    const page = pages.get(path)!;
    const folder = parentPath(path);
    return `<li><a href="${prefix}${page.url}">${escape(page.title)}</a>${folder ? `<span>${escape(folder)}</span>` : ''}</li>`;
  }).join('');
  for (const [path, page] of pages) {
    if (!page.content.firstElementChild?.matches('h1')) {
      const heading = document.createElement('h1');
      heading.textContent = page.title;
      page.content.prepend(heading);
    }
    const folder = parentPath(path);
    const location = folder ? `<p class="folder">${escape(folder)}</p>` : '';
    const backlinks = page.backlinks.size ? `<section class="backlinks" aria-labelledby="backlinks"><h2 id="backlinks">${escape(t('Linked from'))}</h2><ul class="note-list">${noteList(page.backlinks, '../')}</ul></section>` : '';
    const navigation = renderSidebar(menus, path, page.url, expandSubmenus, escape, (url) => localizedUrl(url, page.language));
    const versions = languages.versions(path);
    const switcher = showLanguageSwitcher && versions && versions.size > 1
      ? `<nav class="language-switcher" aria-label="${escape(t('Languages'))}">${[...versions].map(([language, version]) => {
        const label = new Intl.DisplayNames([language], { type: 'language' }).of(language) ?? language;
        return version === path ? `<span lang="${language}" aria-current="page">${escape(label)}</span>`
          : `<a href="./${fileName(urls.get(version)!)}" lang="${language}" hreflang="${language}">${escape(label)}</a>`;
      }).join('')}</nav>` : '';
    const due = page.review?.due;
    const banner = due
      ? `<aside class="review-banner" data-review-due="${due}"${page.review?.status === 'Current' ? ' hidden' : ''}>${escape(t('Review overdue. Due'))} <time datetime="${due}">${due}</time>.</aside>`
      : page.review ? `<aside class="review-banner">${escape(t('This note needs review.'))}</aside>` : '';
    if (due) files.set('review-banner.js', reviewScript);
    files.set(page.url, documentHtml(escape, title, page.title, location + banner + page.content.outerHTML + backlinks,
       false, navigation, Boolean(due), page.language || 'en', switcher));
  }
  const textStyleRules = [...textStyles].map(([style, className]) => `.${className} { ${style}; }`);
  files.set('site.css', [stylesheet, ...textStyleRules].join('\n'));
  files.set('search.js', searchScript);
  files.set('search-index.js', 'globalThis.lodeSearchIndex = ' + JSON.stringify(searchIndex) + ';\n');
  files.set('index.html', documentHtml(escape, title, title, `
<h1>${escape(title)}</h1>
<div id="search" role="search" hidden>
  <label for="query">${escape(t('Search notes'))}</label>
  <input id="query" type="search" placeholder="${escape(t('Search titles and note text'))}" autocomplete="off">
  <p id="search-status" role="status"
    data-empty="${escape(t('No matching notes.'))}"
    data-single="${escape(t('1 note found'))}"
    data-multiple="${escape(t('{count} notes found'))}"
    data-limited="${escape(t('{count} notes found · showing {limit}'))}"></p>
</div>
<ul class="note-list" id="search-results" hidden></ul>
<section id="all-notes" aria-labelledby="notes"><h2 id="notes">${escape(t('All notes'))}</h2>
<ul class="note-list">${noteList(pages.keys(), './')}</ul></section>`, true,
    renderSidebar(menus, '', '', expandSubmenus, escape, (url) => localizedUrl(url, languages.primary)), false, languages.primary || 'en'));
  return { files, images, excluded, warnings: [...warnings], notes: [...pages.keys()] };
}

export type PublishedSite = Awaited<ReturnType<typeof buildSite>>;
