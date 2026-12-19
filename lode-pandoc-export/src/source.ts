import { isScalar, isSeq, parseDocument } from 'yaml';
import type { DocumentSource, DocumentHost } from './host';

interface PandocMetadata { title?: string; subtitle?: string; author?: string[]; date?: string }

// Pandoc's HTML reader turns EPUB note markup into native footnotes.
function preparePandocFootnotes(content: HTMLElement) {
  const sections = [...content.querySelectorAll('section.footnotes')].reverse();
  for (const section of sections) {
    const notes = [...section.querySelectorAll(':scope > ol > li[id^="lode-fn-"]')];
    if (!notes.length) continue;
    section.replaceWith(...notes.map((note) => {
      const aside = document.createElement('aside');
      aside.id = note.id;
      aside.setAttribute('epub:type', 'footnote');
      note.querySelector(':scope > .footnote-backlinks')?.remove();
      aside.replaceChildren(...note.childNodes);
      return aside;
    }));
  }
  for (const link of content.querySelectorAll('a.footnote-ref[id^="lode-fn-"]')) {
    link.setAttribute('epub:type', 'noteref');
    const sup = link.parentElement;
    if (sup?.matches('sup') && sup.childNodes.length === 1) sup.replaceWith(link);
  }
}

export async function preparePandocHtml(source: DocumentSource, writer: string, hasTitle = false) {
  const slides = writer === 'pptx';
  const content = document.createElement('main');
  content.innerHTML = await source.render(slides ? 'slides' : 'note', slides || !hasTitle);
  for (const embed of content.querySelectorAll('.note-embed > .note-embed-content[data-embed-path]')) {
    embed.parentElement?.replaceWith(...embed.childNodes);
  }
  // Hand Pandoc exactly one level-one heading per Lode slide so only Lode slide breaks start slides.
  if (slides) {
    for (const slide of [...content.children]) {
      const first = slide.firstElementChild;
      const heading = document.createElement('h1');
      if (first?.matches('h1, h2, h3, h4, h5, h6')) {
        heading.id = first.id;
        heading.replaceChildren(...first.childNodes);
        first.remove();
      }
      for (const element of slide.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
        const paragraph = document.createElement('p');
        if (element.id) paragraph.id = element.id;
        const strong = document.createElement('strong');
        strong.replaceChildren(...element.childNodes);
        paragraph.append(strong);
        element.replaceWith(paragraph);
      }
      for (const rule of slide.querySelectorAll('hr')) rule.remove();
      slide.replaceWith(heading, ...slide.childNodes);
    }
  } else {
    preparePandocFootnotes(content);
  }
  const title = document.createElement('title');
  title.textContent = source.title;
  return `<!doctype html><html><head><meta charset="utf-8">${writer === 'epub3' && !hasTitle ? title.outerHTML : ''}</head><body>${content.innerHTML}</body></html>`;
}

export function pandocMarkdown(markdown: string, textStyleRanges: DocumentHost['textStyleRanges']) {
  const { source, ranges } = textStyleRanges(markdown);
  const edits: { from: number; to: number; insert: string }[] = [];
  for (const { from, to, attributes, appearance, link } of ranges) {
    const spec: string[] = [];
    if (attributes.smallCaps) spec.push('.smallcaps');
    if (attributes.underline) spec.push('.underline');
    const css = [appearance];
    if (attributes.bold) css.push('font-weight: bold');
    if (attributes.italic) css.push('font-style: italic');
    if (attributes.script) {
      css.push(`vertical-align: ${attributes.script === 'sup' ? 'super' : 'sub'}`);
      if (attributes.fontSize === undefined) css.push('font-size: smaller');
    }
    const style = css.filter(Boolean).join('; ');
    if (style) spec.push(`style="${style}"`);
    const pandocAttributes = `{${spec.join(' ')}}`;

    if (link) {
      // Put the span inside the link label so Pandoc styles the label text.
      edits.push({ from: link.from, to: link.from, insert: '[' });
      edits.push({ from: link.to, to: link.to, insert: `]${pandocAttributes}` });
    }
    edits.push({ from, to, insert: link ? '' : pandocAttributes });
  }
  if (!edits.length) return markdown;
  edits.sort((left, right) => left.from - right.from);
  const chunks: string[] = [];
  let from = 0;
  for (const edit of edits) {
    chunks.push(source.slice(from, edit.from), edit.insert);
    from = edit.to;
  }
  chunks.push(source.slice(from));
  return chunks.join('');
}

export async function preparePandocSource(note: DocumentSource, writer: string, citations: boolean, textStyleRanges: DocumentHost['textStyleRanges']) {
  const { header } = note;
  const metadata: PandocMetadata = {};
  if (header) {
    const properties = parseDocument(header.text, { logLevel: 'silent' });
    if (!properties.errors.length) {
      for (const key of ['title', 'subtitle', 'date'] as const) {
        const value = properties.get(key);
        if (typeof value === 'string' && value.trim()) metadata[key] = value.trim();
      }
      const author = properties.get('author', true);
      const authors = (isSeq(author) ? author.items : [author]).flatMap((item) =>
        isScalar(item) && typeof item.value === 'string' && item.value.trim() ? [item.value.trim()] : []);
      if (authors.length) metadata.author = authors;
    }
  }
  const source = citations ? pandocMarkdown(note.markdown.slice(header?.end ?? 0), textStyleRanges) : await preparePandocHtml(note, writer, !!metadata.title);
  return { source, metadata };
}
