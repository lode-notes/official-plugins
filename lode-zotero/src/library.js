import { t as defaultTranslate } from './translate.js';

export const libraryLimit = 2 * 1024 * 1024;

// Pandoc permits single internal punctuation in unbraced keys.
export const bareKeyPattern = String.raw`[\p{L}\p{N}_]+(?:[.:#$%&+?<>~/\-][\p{L}\p{N}_]+)*`;
const bareKey = new RegExp(`^${bareKeyPattern}$`, 'u');
const usableKey = /^[^\s{}\\\p{Cc}]{1,256}$/u;

export function libraryPath(settings, t = defaultTranslate) {
  const path = typeof settings['library-path'] === 'string' ? settings['library-path'].trim() : '';
  if (!/\.json$/iu.test(path) || /[\\:*?"<>|\p{Cc}]/u.test(path)
    || path.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(t('Set Zotero library path to a project-relative .json file, such as zotero.json.'));
  }
  return path;
}

const field = (value) => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
const clean = (value) => field(value).replace(/<\/?(?:i|b|em|strong|sup|sub|span|smallcaps|sc)(?:\s[^<>]*)?>/giu, '')
  .replace(/\s+/gu, ' ');

export function parseLibrary(text, t = defaultTranslate) {
  let input;
  try {
    input = JSON.parse(text.replace(/^\uFEFF/u, ''));
  } catch {
    throw new Error(t('The Zotero library is not valid UTF-8 CSL JSON.'));
  }
  if (!Array.isArray(input)) throw new Error(t('Export your Zotero library as CSL JSON or Better CSL JSON.'));

  const references = new Map();
  for (const item of input) {
    if (!item || typeof item !== 'object' || typeof item.type !== 'string') {
      throw new Error(t('Every item in the Zotero export must have a CSL type.'));
    }
    const key = field(item['citation-key']) || field(item.id);
    if (!usableKey.test(key)) throw new Error(t('A Zotero item is missing a usable citation key. Set its Citation Key in Zotero and export again.'));
    if (references.has(key)) throw new Error(t('Duplicate Zotero citation key “{key}”. Fix the duplicates in Zotero and export again.', { key: key.slice(0, 80) }));
    references.set(key, item);
  }
  return references;
}

function creators(item) {
  const names = [item.author, item.editor].find((list) => Array.isArray(list) && list.length) ?? [];
  return names.filter((name) => name && typeof name === 'object').map((name) =>
    clean(name.literal) || [clean(name.given), clean(name['non-dropping-particle']), clean(name.family), clean(name.suffix)]
      .filter(Boolean).join(' ')).filter(Boolean);
}

const year = (item) => clean(item.issued?.['date-parts']?.[0]?.[0]) || clean(item.issued?.literal);
const title = (item, t) => clean(item.title) || t('Untitled reference');

export function searchIndex(references, t = defaultTranslate) {
  return [...references].map(([key, item]) => ({
    key, title: title(item, t), authors: creators(item).join(', '), year: year(item),
  }));
}

export function suggestions(index, query, braced) {
  const needle = query.toLowerCase();
  const groups = [[], []];
  for (const item of index) {
    const key = item.key.toLowerCase();
    if (key.startsWith(needle)) groups[0].push(item);
    else if (`${key} ${item.authors} ${item.year} ${item.title}`.toLowerCase().includes(needle)) groups[1].push(item);
  }
  return groups.flat().slice(0, 25).map((item) => {
    const metadata = [item.authors, item.year, item.title].filter(Boolean).join(' · ');
    const labelKey = braced ? `{${item.key}}` : item.key;
    const label = `${labelKey} · ${metadata}`;
    const match = label.toLowerCase().indexOf(needle);
    // CodeMirror matches against the label. Keep the matched term visible even
    // when the bibliographic metadata would push it past the host's label limit.
    const visibleLabel = match + needle.length <= 100 ? label
      : `${braced ? '{' : ''}${label.slice(match)} · ${item.key}`;
    return {
      label: visibleLabel.slice(0, 100),
      detail: metadata.slice(0, 200),
      insert: braced || !bareKey.test(item.key) ? `{${item.key}}` : item.key,
    };
  });
}

// Escape Markdown punctuation so imported metadata cannot create links, HTML or headings.
const markdownText = (value) => value.replace(/[\\\x60*_{}\[\]()<>#|~$!&]/gu, '\\$&');
const sentence = (value) => /[.?!]$/u.test(value) ? value : `${value}.`;

export function markdownBibliography(references, t = defaultTranslate) {
  const entries = [...references.values()].map((item) => {
    const author = creators(item).join('; ');
    const date = year(item) || t('n.d.');
    const volume = clean(item.volume);
    const issue = clean(item.issue);
    const periodical = [clean(item['container-title']), volume, issue ? `(${issue})` : '', clean(item.page)]
      .filter(Boolean).join(', ');
    const doi = field(item.DOI);
    const url = doi ? `https://doi.org/${doi}` : field(item.URL);
    const source = [periodical, clean(item.publisher)].filter(Boolean).join('. ');
    const heading = author ? `${markdownText(author)} (${markdownText(date)})` : `(${markdownText(date)})`;
    const identifier = /^https?:\/\/[^\s<>\\]+$/iu.test(url) ? ` <${url}>` : '';
    return [sentence(heading), sentence(markdownText(title(item, t))), source && sentence(markdownText(source))]
      .filter(Boolean).join(' ') + identifier;
  });
  return `# ${markdownText(t('Bibliography'))}\n\n${entries.join('\n\n')}\n`;
}

export function cslBibliography(references) {
  return `${JSON.stringify([...references].map(([id, item]) => ({ ...item, id })), null, 2)}\n`;
}
