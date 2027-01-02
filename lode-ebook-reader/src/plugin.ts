import { t } from './translate.js';
import type { PluginAttachmentDestination, PluginProjectFiles, PluginSettings, TrustedPluginContextV15 } from '@lode/plugin-sdk';
import { bookLimit, cfiAt, contents, readBook, resolveCfi, type OpenBook } from './book';
import { chapter, displayRange, matchRange } from './chapter';
import { registerCalibre, type CalibreLibrary } from './calibre';
import { activate as registerAutoScroll } from './webview.js';

const styles = `
  .lode-ebook { display: flex; flex-direction: column; min-height: 0; height: 100%; }
  .lode-ebook-tools { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; padding: .6rem; }
  .lode-ebook-body { display: flex; min-height: 0; flex: 1; }
  .lode-ebook-toc { flex: 0 1 15rem; max-width: 40%; padding: .5rem; overflow: auto; }
  .lode-ebook-toc input, .lode-ebook-toc button { width: 100%; }
  .lode-ebook-toc button { text-align: start; white-space: normal; }
  .lode-ebook-scroll { flex: 1; min-width: 0; overflow: auto; }
  .lode-ebook-page { max-width: 44rem; padding: 1rem; margin-inline: auto; line-height: 1.65; overflow-wrap: anywhere; }
  .lode-ebook-page img { max-width: 100%; height: auto; }
  @media (max-width: 600px), (pointer: coarse) {
    .lode-ebook-tools { flex-wrap: nowrap; overflow-x: auto; }
    .lode-ebook-tools > * { flex: none; }
    .lode-ebook button { min-height: 44px; }
    .lode-ebook-body { flex-direction: column; }
    .lode-ebook-toc { max-width: none; max-height: 40%; }
    .lode-ebook-scroll { min-height: 0; }
  }
  .lode-ebook-page pre { white-space: pre-wrap; }
  .lode-ebook-page .lode-ebook-match { background: var(--highlight, #e0bd54); }
  ::highlight(lode-ebook-hit) { background: #f8da78; color: #242018; }
`;

async function open(files: PluginProjectFiles, path: string, signal: AbortSignal) {
  const file = await files.stat(path);
  return readBook(await files.read(file, bookLimit, signal), signal);
}

export async function searchText(book: OpenBook, signal: AbortSignal) {
  const labels = new Map<string, string>();
  for (const row of contents(book)) if (!labels.has(row.path)) labels.set(row.path, row.label);
  const passages: { text: string; locator: string; label: string }[] = [];
  let characters = 0;
  for (const [index, section] of book.sections.entries()) {
    signal.throwIfAborted();
    const data = await chapter(book, index);
    for (const { text, locator } of data.passages) {
      characters += text.length;
      if (characters > 8_000_000) return passages;
      passages.push({ text, locator, label: labels.get(section.id) ?? t('Chapter {number}', { number: index + 1 }) });
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return passages;
}

export function activate(api: TrustedPluginContextV15 & { calibreLibrary?: CalibreLibrary }) {
  registerAutoScroll(api);
  if (!api.projectFiles || !api.workspace.registerFileViewer) return;
  const files = api.projectFiles;
  api.addStyle(styles);
  const openCalibre = api.platform === 'desktop' && api.calibreLibrary
    ? registerCalibre(api, files, api.calibreLibrary) : undefined;
  api.workspace.registerFileViewer('epub', (root, { path, signal, destination }) => {
    const lifetime = new AbortController();
    let close: (() => void) | undefined;
    function dispose() {
      signal.removeEventListener('abort', dispose);
      lifetime.abort();
      close?.();
      close = undefined;
    }
    if (signal.aborted) return dispose;
    signal.addEventListener('abort', dispose, { once: true });
    root.textContent = t('Opening EPUB…');
    void open(files, path, lifetime.signal).then((book) => {
      if (lifetime.signal.aborted) { void book.close(); return; }
      close = () => { void book.close(); };
      close = mount(root, book, path, api.project, lifetime.signal, api.settings, destination, openCalibre);
    }).catch((error) => {
      if (!lifetime.signal.aborted) root.textContent = error instanceof Error ? error.message : String(error);
    });
    return dispose;
  }, {
    async searchText(path, signal) {
      const book = await open(files, path, signal);
      try { return await searchText(book, signal); }
      finally { await book.close(); }
    },
  });
}

function mount(root: HTMLElement, book: OpenBook, path: string, project: string | null, signal: AbortSignal,
  settings: PluginSettings, destination?: PluginAttachmentDestination, openCalibre?: () => Promise<boolean>) {
  const reader = document.createElement('section');
  reader.className = 'lode-ebook';
  const tools = document.createElement('div');
  tools.className = 'lode-ebook-tools';
  const body = document.createElement('div');
  body.className = 'lode-ebook-body';
  const nav = document.createElement('nav');
  nav.className = 'lode-ebook-toc';
  nav.setAttribute('aria-label', t('Table of contents'));
  nav.hidden = settings['show-contents'] !== true;
  const scroll = document.createElement('div');
  scroll.className = 'lode-ebook-scroll';
  scroll.tabIndex = 0;
  scroll.setAttribute('aria-label', t('Book chapter'));
  const page = document.createElement('article');
  page.className = 'lode-ebook-page';
  const textSize = settings['text-size'];
  if (typeof textSize === 'string' && ['85%', '100%', '115%', '130%', '150%'].includes(textSize)) {
    page.style.fontSize = textSize;
  }
  if (book.book.dir === 'rtl') page.dir = 'rtl';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const filter = document.createElement('input');
  filter.type = 'search';
  filter.placeholder = t('Filter chapters');
  filter.setAttribute('aria-label', t('Filter chapters'));
  const links = document.createElement('div');
  nav.append(filter, links);
  scroll.append(page);
  body.append(nav, scroll);
  reader.append(tools, body);
  root.replaceChildren(reader);

  const rows = contents(book);
  const rememberPosition = settings['remember-position'] !== false;
  const positionKey = `lode.ebook.position.${JSON.stringify([project, path])}`;
  let current: Awaited<ReturnType<typeof chapter>> | undefined;
  let index = 0;
  let generation = 0;
  let saveTimer: ReturnType<typeof setTimeout>;
  let urls: string[] = [];
  let hit: Range | undefined;
  let marked: HTMLElement | undefined;

  function clearResources() {
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    if (hit) CSS.highlights?.get('lode-ebook-hit')?.delete(hit);
    hit = undefined;
    marked?.classList.remove('lode-ebook-match');
    marked = undefined;
  }

  function visiblePassage() {
    if (!current) return;
    const top = scroll.getBoundingClientRect().top;
    return current.passages.find(({ nodes }) => (nodes[0].rendered.parentElement?.getBoundingClientRect().bottom ?? 0) > top)
      ?? current.passages.at(-1);
  }

  function remember(initial = false) {
    if (!rememberPosition || !current) return;
    if (!scroll.clientHeight && !initial) return;
    try {
      const locator = scroll.clientHeight ? visiblePassage()?.locator : current.passages[0]?.locator;
      localStorage.setItem(positionKey, JSON.stringify({ index, locator }));
    } catch { /* The reader also works with storage disabled. */ }
  }

  function button(label: string, run: () => void, parent: HTMLElement = tools) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = label;
    item.addEventListener('click', run);
    parent.append(item);
    return item;
  }

  const toc = button(t('Contents'), () => {
    nav.hidden = !nav.hidden;
    toc.setAttribute('aria-expanded', String(!nav.hidden));
    if (!nav.hidden) { drawToc(); filter.focus(); }
  });
  toc.setAttribute('aria-expanded', String(!nav.hidden));
  let navigationIndex = 0;
  const prev = button(t('Previous chapter'), () => { void show(navigationIndex - 1); });
  const next = button(t('Next chapter'), () => { void show(navigationIndex + 1); });
  prev.disabled = next.disabled = true;
  function updateNavigation(chapterIndex: number) {
    navigationIndex = chapterIndex;
    prev.disabled = chapterIndex === 0;
    next.disabled = chapterIndex + 1 === book.sections.length;
    drawToc();
  }
  button(t('Copy passage link'), () => { void copyLink(); });
  if (openCalibre) button(t('Calibre Library'), () => {
    void openCalibre().catch((error) => { status.textContent = String(error); });
  });
  tools.append(status);
  function drawToc() {
    if (nav.hidden) return;
    const query = filter.value.trim().toLocaleLowerCase();
    links.replaceChildren();
    for (const row of rows) {
      if (!row.label.toLocaleLowerCase().includes(query)) continue;
      const item = button(row.label, () => { void goToSection(row.path, row.fragment); }, links);
      item.style.paddingInlineStart = `${Math.min(row.depth, 5) * .65 + .35}rem`;
      if (row.path === book.sections[index]?.id) item.setAttribute('aria-current', 'location');
    }
    if (!links.childElementCount) links.textContent = t('No matching chapters.');
  }
  filter.addEventListener('input', drawToc);
  page.addEventListener('click', (event) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-book-path]');
    if (!link) return;
    event.preventDefault();
    void goToSection(link.dataset.bookPath!, link.dataset.bookFragment ?? '');
  });
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(remember, 200);
  }
  if (rememberPosition) scroll.addEventListener('scroll', scheduleSave, { passive: true });

  function goToSection(section: string, fragment: string) {
    return show(book.sections.findIndex(({ id }) => id === section), undefined, fragment);
  }

  function focusTarget(target: Element | Range) {
    const rect = target.getBoundingClientRect();
    scroll.scrollTop += rect.top - scroll.getBoundingClientRect().top - 16;
  }

  async function show(chapterIndex: number, target?: PluginAttachmentDestination, fragment?: string) {
    if (!book.sections[chapterIndex] || signal.aborted) return;
    const request = ++generation;
    status.textContent = t('Opening chapter…');
    try {
      const data = await chapter(book, chapterIndex, true);
      if (request !== generation || signal.aborted) return;
      clearResources();
      current = data;
      index = chapterIndex;
      page.replaceChildren(data.content);
      status.textContent = t('Chapter {number} of {total}', { number: index + 1, total: book.sections.length });
      scroll.scrollTop = 0;
      updateNavigation(index);
      const byId = fragment ? data.ids.get(fragment) : undefined;
      if (byId) focusTarget(byId);
      if (target) {
        const passage = data.passages.find(({ locator }) => locator === target.locator);
        const resolved = resolveCfi(book, target.locator);
        let range: Range | undefined;
        try {
          if (passage && target.from !== undefined && target.to !== undefined) range = matchRange(passage, target.from, target.to);
          else if (resolved?.index === index) range = displayRange(resolved.anchor(data.doc), data.textNodes);
        } catch { /* The book may have been replaced since this link was created. */ }
        if (range) {
          focusTarget(range);
          if (!range.collapsed && CSS.highlights && typeof Highlight === 'function') {
            if (!CSS.highlights.has('lode-ebook-hit')) CSS.highlights.set('lode-ebook-hit', new Highlight());
            CSS.highlights.get('lode-ebook-hit')!.add(range);
            hit = range;
          } else if (!range.collapsed) {
            marked = range.startContainer.parentElement ?? undefined;
            marked?.classList.add('lode-ebook-match');
          }
        } else if (passage?.nodes[0].rendered.parentElement) focusTarget(passage.nodes[0].rendered.parentElement);
        else status.textContent = t('This passage could not be located in the current book.');
      }
      if (scroll.clientHeight || !target) remember(true);
      for (const { path: imagePath, target: image } of data.images) {
        if (request !== generation || signal.aborted) break;
        const blob = await book.image(imagePath).catch(() => undefined);
        if (!blob || request !== generation || signal.aborted) continue;
        image.src = URL.createObjectURL(blob);
        urls.push(image.src);
      }
    } catch (error) {
      if (request !== generation || signal.aborted) return;
      status.textContent = error instanceof Error ? error.message : String(error);
      updateNavigation(chapterIndex);
    }
  }

  async function copyLink() {
    if (!current) return;
    const selection = window.getSelection();
    const selected = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
    const range = selected && !selected.collapsed && page.contains(selected.commonAncestorContainer) ? selected : hit;
    let locator = visiblePassage()?.locator;
    if (range) {
      const sources = new Map([...current.textNodes].map(([source, rendered]) => [rendered, source]));
      const start = sources.get(range.startContainer as Text);
      const end = sources.get(range.endContainer as Text);
      if (start && end) locator = cfiAt(current.section, start, range.startOffset, end, range.endOffset);
    }
    if (!locator) return;
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    try {
      await navigator.clipboard.writeText(`[${t('Book passage')}](</${encodedPath}#${encodeURIComponent(locator)}>)`);
      status.textContent = t('Passage link copied.');
    } catch { status.textContent = t('Could not copy the passage link.'); }
  }

  let saved: { index?: number; locator?: string } | undefined;
  if (rememberPosition) {
    try { saved = JSON.parse(localStorage.getItem(positionKey) ?? 'null') ?? undefined; } catch { /* Start at the first chapter. */ }
  }
  const locator = destination?.locator ?? saved?.locator;
  const resolved = locator && resolveCfi(book, locator);
  const start = resolved ? resolved.index : Number.isSafeInteger(saved?.index) && book.sections[saved!.index!] ? saved!.index! : 0;
  void show(start, destination ?? (resolved ? { locator: locator! } : undefined));
  return () => {
    scroll.removeEventListener('scroll', scheduleSave);
    clearTimeout(saveTimer);
    remember();
    clearResources();
    void book.close();
  };
}
