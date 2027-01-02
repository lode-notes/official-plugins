import { archiveLink, cfiAt, type OpenBook } from './book';
import { t } from './translate.js';

const inline = new Set('a abbr b br cite code del em i kbd q s samp small span strong sub sup u var wbr'.split(' '));
const blocks = new Set('article aside blockquote dd details div dl dt figcaption figure h1 h2 h3 h4 h5 h6 hr li main ol p pre section summary table tbody td th thead tr ul'.split(' '));
const omitted = new Set('applet audio button canvas embed form head iframe input link math meta noscript object script select style svg template textarea video'.split(' '));
type TextPair = { source: Text; rendered: Text };
type Passage = { locator: string; nodes: TextPair[]; text: string };

function parseChapter(markup: string) {
  const xml = new DOMParser().parseFromString(markup, 'application/xhtml+xml');
  const body = xml.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'body')[0];
  if (body && !xml.querySelector('parsererror')) return { doc: xml, body };
  // A detached template keeps even malformed legacy HTML inert while we read it.
  const doc = document.implementation.createHTMLDocument();
  const template = doc.createElement('template');
  template.innerHTML = markup;
  doc.body.append(template.content);
  return { doc, body: doc.body };
}

export async function chapter(book: OpenBook, index: number, renderImages = false) {
  const section = book.sections[index];
  const markup = await book.loadText(section.id);
  if (markup == null) throw new Error(t('Chapter file is missing.'));
  const { doc, body } = parseChapter(markup);
  const content = document.createDocumentFragment();
  const ids = new Map<string, HTMLElement>();
  const textNodes = new Map<Text, Text>();
  const images: { target: HTMLImageElement; path: string }[] = [];
  const passages: Passage[] = [];
  let nodes: TextPair[] = [];

  const finishPassage = () => {
    if (!nodes.length) return;
    const text = nodes.map(({ source }) => source.data).join('');
    if (text.trim()) passages.push({ locator: cfiAt(section, nodes[0].source), nodes, text });
    nodes = [];
  };

  function visit(source: Node, target: ParentNode, depth: number) {
    if (depth > 128) return;
    if (source.nodeType === Node.TEXT_NODE || source.nodeType === Node.CDATA_SECTION_NODE) {
      const text = source as Text;
      const rendered = document.createTextNode(text.data);
      nodes.push({ source: text, rendered });
      textNodes.set(text, rendered);
      target.append(rendered);
      return;
    }
    if (source.nodeType !== Node.ELEMENT_NODE) return;
    const element = source as Element;
    const tag = element.localName.toLowerCase();
    if (omitted.has(tag) || element.hasAttribute('hidden')) return;
    const block = blocks.has(tag) || tag === 'br';
    if (block) finishPassage();
    if (tag === 'img') {
      if (!renderImages) return;
      const link = archiveLink(element.getAttribute('src') ?? '', section.id);
      if (!link?.path || link.path === section.id) return;
      const image = document.createElement('img');
      image.alt = element.getAttribute('alt') ?? '';
      image.decoding = 'async';
      target.append(image);
      images.push({ target: image, path: link.path });
      return;
    }
    const clean = inline.has(tag) || block ? document.createElement(tag) : document.createElement('span');
    if (clean instanceof HTMLDetailsElement) clean.open = true;
    const id = element.id || element.getAttribute('name');
    if (id && !ids.has(id)) ids.set(id, clean);
    const dir = element.getAttribute('dir');
    if (dir === 'ltr' || dir === 'rtl' || dir === 'auto') clean.dir = dir;
    const lang = element.getAttribute('lang') || element.getAttribute('xml:lang');
    if (lang) clean.lang = lang;
    if (tag === 'a') {
      const href = element.getAttribute('href');
      const link = href && archiveLink(href, section.id);
      if (link && book.sections.some(({ id }) => id === link.path)) {
        clean.setAttribute('href', '#');
        clean.dataset.bookPath = link.path;
        clean.dataset.bookFragment = link.fragment;
      }
    }
    target.append(clean);
    for (const child of element.childNodes) visit(child, clean, depth + 1);
    if (block) finishPassage();
  }
  for (const node of body.childNodes) visit(node, content, 0);
  finishPassage();
  return { doc, content, ids, textNodes, passages, images, section };
}

export function matchRange(passage: Passage, from: number, to: number) {
  if (from < 0 || from >= to || to > passage.text.length) return;
  const range = document.createRange();
  let offset = 0;
  for (const { rendered } of passage.nodes) {
    const end = offset + rendered.length;
    if (offset <= from && from < end) range.setStart(rendered, from - offset);
    if (offset < to && to <= end) {
      range.setEnd(rendered, to - offset);
      return range;
    }
    offset = end;
  }
}

export function displayRange(source: Range, nodes: ReadonlyMap<Text, Text>) {
  const from = nodes.get(source.startContainer as Text);
  const to = nodes.get(source.endContainer as Text);
  if (!from || !to) return;
  const range = document.createRange();
  range.setStart(from, source.startOffset);
  range.setEnd(to, source.endOffset);
  return range;
}
