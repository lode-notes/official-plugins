/** @typedef {{ term: string; path: string; anchor: string }} GlossaryEntry */

const heading = 'h1,h2,h3,h4,h5,h6';
const excluded = `a,button,code,pre,kbd,samp,script,style,textarea,summary,svg,math,[hidden],[data-embed-path],[data-plugin-renderer],${heading}`;
const word = '[\\p{L}\\p{M}\\p{N}_]';
const termKey = (value) => value.trim().replace(/\s+/gu, ' ').toLowerCase().replaceAll('ς', 'σ').replaceAll('ſ', 's');

/** @param {Iterable<GlossaryEntry>} entries */
export function glossaryMatcher(entries) {
  const terms = new Map();
  for (const entry of entries) {
    const key = termKey(entry.term);
    if (/[\p{L}\p{N}]/u.test(key)) terms.set(key, terms.has(key) ? null : entry);
  }
  const alternatives = [...terms.keys()].filter((key) => terms.get(key))
    .sort((a, b) => b.length - a.length)
    .map((key) => key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&').replaceAll(' ', '\\s+'));
  if (!alternatives.length) return;
  const pattern = new RegExp(`(?<!${word})(?:${alternatives.join('|')})(?!${word})`, 'giu');

  /** @param {HTMLElement} root @param {(entry: GlossaryEntry) => HTMLAnchorElement} makeLink */
  return (root, makeLink) => {
    const document = root.ownerDocument;
    const walker = document.createTreeWalker(root, 4); // SHOW_TEXT
    const textNodes = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.parentElement?.closest(excluded)) textNodes.push(node);
    }
    const seen = new Set();
    const restore = [];
    for (const node of textNodes) {
      const text = node.textContent ?? '';
      const fragment = document.createDocumentFragment();
      let end = 0;
      for (const match of text.matchAll(pattern)) {
        const key = termKey(match[0]);
        const entry = terms.get(key);
        if (!entry || seen.has(key)) continue;
        seen.add(key);
        const link = makeLink(entry);
        link.classList.add('lode-glossary-link');
        link.textContent = match[0];
        fragment.append(text.slice(end, match.index), link);
        end = match.index + match[0].length;
      }
      if (!end) continue;
      fragment.append(text.slice(end));
      const [first, ...rest] = fragment.childNodes;
      node.replaceWith(fragment);
      restore.push(() => {
        first.replaceWith(node);
        for (const piece of rest) piece.remove();
      });
    }
    return () => { for (const undo of restore) undo(); };
  };
}
