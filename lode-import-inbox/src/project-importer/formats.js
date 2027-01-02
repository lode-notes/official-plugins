import { t } from '../translate.js';
import { DomUtils, parseDocument } from 'htmlparser2';
import { unzipSync } from 'fflate';
import { md5 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { decodeBase64, decodeText } from './encoding.js';
import { encodedPath, nameOf, parentOf, portableName, relativePath, stemOf, uniquePath } from './paths.js';

const tick = String.fromCharCode(96);
const inputFileLimit = 2 * 1024 * 1024;
export const sourceLimit = inputFileLimit;
const unpackedLimit = 3 * 1024 * 1024;
const entryLimit = 1000;

function markdownText(text) {
  return text.replace(/[\\*_\[\]<>]/gu, '\\$&');
}

function markdownNote(title, properties, body) {
  const fields = Object.entries(properties).filter(([, value]) => value !== undefined && value !== '' && value !== null);
  const yaml = fields.length ? '---\n' + fields.map(([key, value]) => JSON.stringify(key) + ': ' + JSON.stringify(value)).join('\n') + '\n---\n\n' : '';
  return yaml + '# ' + markdownText(String(title).replace(/\s+/gu, ' ').trim()) + '\n\n' + body.trim() + '\n';
}

function dateStamp(value) {
  if (typeof value !== 'string') return;
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u.exec(value);
  return match ? match[1] + '-' + match[2] + '-' + match[3] + 'T' + match[4] + ':' + match[5] + ':' + match[6] + 'Z' : undefined;
}

function micros(value) {
  if (typeof value !== 'number') return;
  const date = new Date(value / 1000);
  if (Number.isFinite(date.valueOf())) return date.toISOString();
}

function hyperlink(label, path, image = false) {
  return (image ? '!' : '') + '[' + markdownText(label) + '](<' + path + '>)';
}

function standardLink(url) {
  return /^(?:https?:\/\/|mailto:)/iu.test(url) && !/[<>\s]/u.test(url) ? url : undefined;
}

function htmlMarkdown(source, media = new Map()) {
  function render(node, context, depth) {
    if (depth > 80) throw new Error(t('A note has more than 80 levels of nested markup.'));
    if (node.type === 'text') return markdownText(node.data.replace(/\u00a0/gu, ' '));
    const tag = node.name;
    const attributes = node.attribs ?? {};
    if (['script', 'style', 'head', 'iframe', 'object'].includes(tag)) return '';
    if (tag === 'en-todo') return attributes.checked === 'true' ? '- [x] ' : '- [ ] ';
    if (tag === 'en-media') {
      const file = media.get(attributes.hash?.toLowerCase());
      return file ? hyperlink(file.name, encodedPath(file.path), file.image) : '[Missing attachment]';
    }
    const descend = (child, next = context) => render(child, next, depth + 1);
    if (tag === 'pre' || tag === 'code') {
      const body = DomUtils.textContent(node);
      let longest = 0;
      for (const run of body.matchAll(/[\u0060]+/gu)) longest = Math.max(longest, run[0].length);
      const fence = tick.repeat(Math.max(tag === 'pre' ? 3 : 1, longest + 1));
      return tag === 'pre' ? '\n\n' + fence + '\n' + body + '\n' + fence + '\n\n' : fence + ' ' + body + ' ' + fence;
    }
    if (tag === 'ul' || tag === 'ol') {
      const indent = '  '.repeat(context.list);
      const items = (node.children ?? []).filter((child) => child.name === 'li').map((child, index) => {
        const children = child.children ?? [];
        const plain = children.filter((item) => item.name !== 'ul' && item.name !== 'ol').map((item) => descend(item)).join('').trim();
        const lists = children.filter((item) => item.name === 'ul' || item.name === 'ol')
          .map((item) => descend(item, { list: context.list + 1 })).join('');
        const prefix = tag === 'ul' ? '- ' : (index + 1) + '. ';
        const body = plain.startsWith('- [') ? plain : prefix + plain;
        return indent + body.replace(/\n+/gu, '\n' + indent + '   ') + lists;
      });
      return '\n' + items.join('\n') + '\n';
    }
    const body = (node.children ?? []).map((child) => descend(child)).join('');
    if (tag === 'a') {
      const url = standardLink(attributes.href ?? '');
      return url ? hyperlink(DomUtils.textContent(node), url) : body;
    }
    if (tag === 'img') {
      const url = standardLink(attributes.src ?? '');
      return url ? hyperlink(attributes.alt ?? 'Image', url, true) : markdownText(attributes.alt ?? '');
    }
    if (tag === 'br') return '\n';
    if (tag === 'hr') return '\n\n---\n\n';
    if (['p', 'div', 'section', 'tr', 'table'].includes(tag)) return '\n' + body + '\n';
    if (tag === 'td' || tag === 'th') return body + ' ';
    if (tag === 'blockquote') return '\n' + body.trim().split('\n').map((line) => '> ' + line).join('\n') + '\n';
    if (/^h[1-6]$/u.test(tag ?? '')) return '\n\n' + '#'.repeat(Number(tag[1])) + ' ' + body.trim() + '\n\n';
    if (tag === 'strong' || tag === 'b') return body.trim() ? '**' + body.trim() + '**' : body;
    if (tag === 'em' || tag === 'i') return body.trim() ? '*' + body.trim() + '*' : body;
    if (tag === 's' || tag === 'del' || tag === 'strike') return body.trim() ? '~~' + body.trim() + '~~' : body;
    return body;
  }
  return render(parseDocument(source, { recognizeSelfClosing: true }), { list: 0 }, 0).trim();
}

const child = (node, name) => node.children?.find((entry) => entry.name === name);
const children = (node, name) => node.children?.filter((entry) => entry.name === name) ?? [];
const textOf = (node, name) => DomUtils.textContent(child(node, name) ?? []).trim();
const noteItem = (path, markdown) => ({ kind: 'note', path, markdown });
const assetItem = (path, bytes) => ({ kind: 'attachment', path, bytes });

function evernote(text) {
  const xml = parseDocument(text, { xmlMode: true });
  const exportNode = child(xml, 'en-export');
  if (!exportNode) throw new Error(t('Choose an Evernote ENEX export.'));
  const used = new Set();
  return children(exportNode, 'note').flatMap((note) => {
    const title = textOf(note, 'title') || 'Untitled';
    const path = uniquePath(portableName(title) + '.md', used);
    const media = new Map();
    const assets = children(note, 'resource').flatMap((resource, index) => {
      const data = textOf(resource, 'data');
      if (!data) return [];
      const bytes = decodeBase64(data);
      const mime = textOf(resource, 'mime');
      const type = mime.split('/').at(-1);
      const extension = /^[a-z0-9]{1,8}$/iu.test(type) ? type : 'bin';
      const name = textOf(child(resource, 'resource-attributes') ?? {}, 'file-name') || 'Attachment ' + (index + 1) + '.' + extension;
      const output = portableName(name).replace(/\.md$/iu, '.md.txt');
      const asset = uniquePath('Attachments/' + stemOf(path) + '/' + output, used);
      const hash = bytesToHex(md5(bytes));
      if (media.has(hash)) return [];
      media.set(hash, { path: asset, name, image: /^image\/(?:png|jpe?g|gif|webp|bmp)$/iu.test(mime) });
      return [assetItem(asset, bytes)];
    });
    const attributes = child(note, 'note-attributes') ?? {};
    const body = htmlMarkdown(textOf(note, 'content'), media);
    const unused = [...media.values()].filter(({ path: asset }) => !body.includes(encodedPath(asset)));
    const links = unused.map(({ path: asset, name, image }) => hyperlink(name, encodedPath(asset), image)).join('\n');
    const markdown = markdownNote(title, {
      created: dateStamp(textOf(note, 'created')), updated: dateStamp(textOf(note, 'updated')),
      tags: children(note, 'tag').map((tag) => DomUtils.textContent(tag).trim()).filter(Boolean),
      author: textOf(attributes, 'author'), source: textOf(attributes, 'source-url'),
    }, [body, links].filter(Boolean).join('\n\n'));
    return [...assets, noteItem(path, markdown)];
  });
}

function keepData(value) {
  return value && typeof value === 'object' && (typeof value.textContent === 'string' || typeof value.textContentHtml === 'string'
    || Array.isArray(value.listContent) || Array.isArray(value.attachments));
}

function keep(value, path, lookup) {
  if (!keepData(value)) throw new Error(t('Choose a Google Keep note JSON export.'));
  const title = typeof value.title === 'string' && value.title.trim() ? value.title : stemOf(path);
  const list = Array.isArray(value.listContent) ? value.listContent.filter((item) => typeof item?.text === 'string')
    .map(({ text, isChecked }) => (isChecked ? '- [x] ' : '- [ ] ') + markdownText(text).replace(/\n/gu, '\n  ')).join('\n') : '';
  const links = (Array.isArray(value.attachments) ? value.attachments : []).flatMap((asset) => {
    if (typeof asset?.filePath !== 'string') return [];
    const target = lookup(asset.filePath);
    if (!target) return ['[Missing attachment: ' + markdownText(nameOf(asset.filePath)) + ']'];
    return [hyperlink(nameOf(asset.filePath), encodedPath(target), /\.(?:png|jpe?g|gif|webp|bmp)$/iu.test(target))];
  });
  const properties = {
    created: micros(value.createdTimestampUsec), updated: micros(value.userEditedTimestampUsec),
    tags: Array.isArray(value.labels) ? value.labels.flatMap((label) => typeof label?.name === 'string' ? [label.name] : []) : [],
    archived: value.isArchived === true ? true : undefined, pinned: value.isPinned === true ? true : undefined,
    color: typeof value.color === 'string' ? value.color : undefined,
  };
  const body = typeof value.textContent === 'string' ? markdownText(value.textContent)
    : typeof value.textContentHtml === 'string' ? htmlMarkdown(value.textContentHtml) : '';
  return markdownNote(title, properties, [body, list, ...links].filter(Boolean).join('\n\n'));
}

function delimited(text, delimiter) {
  const rows = [];
  let row = [], cell = '', quoted = false, closed = false;
  for (let index = 0; index <= text.length; index++) {
    const character = text[index] ?? '\n';
    if (quoted && index === text.length) throw new Error(t('Close the quoted cell in the spreadsheet.'));
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { cell += '"'; index++; }
      else if (character === '"') { quoted = false; closed = true; }
      else cell += character;
    } else if (character === delimiter || character === '\n') {
      row.push(cell);
      cell = '';
      closed = false;
      if (character === '\n') {
        if (row.some((value) => value.trim())) rows.push(row);
        row = [];
      }
    } else if (character === '"' && !cell && !closed) quoted = true;
    else {
      if (closed || character === '"') throw new Error(t('Check for a misplaced quote in the spreadsheet.'));
      cell += character;
    }
  }
  return rows;
}

function spreadsheet(text, delimiter) {
  const [header, ...rows] = delimited(text, delimiter);
  const names = header?.map((value) => value.trim()) ?? [];
  if (!names.length || names.some((name) => !name) || new Set(names).size !== names.length || rows.some((row) => row.length !== names.length)) {
    throw new Error(t('Use a spreadsheet with unique headers and the same number of cells on each row.'));
  }
  const used = new Set();
  return rows.map((row, index) => {
    const title = row[0].trim() || 'Row ' + (index + 1);
    const path = uniquePath(portableName(title) + '.md', used);
    return noteItem(path, markdownNote(title, Object.fromEntries(names.map((name, column) => [name, row[column]])), ''));
  });
}

function readZip(bytes) {
  let total = 0, entries = 0;
  const names = new Set();
  return Object.entries(unzipSync(bytes, { filter({ name, originalSize }) {
    if (++entries > entryLimit) throw new Error(t('This archive contains more than 1,000 entries. Split the export into smaller archives.'));
    if (!name || name === '__proto__' || name.startsWith('/') || /[\\:\0]/u.test(name) || name.split('/').some((segment) => segment === '..' || segment === '.')) {
      throw new Error(t('The archive contains an invalid path.'));
    }
    if (name.endsWith('/') || name.split('/').some((segment) => segment.startsWith('.') || segment === '__MACOSX')) return false;
    if (names.has(name)) throw new Error(t('The archive contains multiple copies of the same path: {path}', { path: name }));
    names.add(name);
    total += originalSize;
    if (total > unpackedLimit) throw new Error(t('The archive expands beyond 3 MiB. Split the export into smaller archives.'));
    return true;
  } }));
}

function linkTarget(from, target) {
  try {
    const parts = parentOf(from).split('/').filter(Boolean);
    for (const part of decodeURIComponent(target).split('/')) {
      if (part === '..') { if (!parts.length) return; parts.pop(); }
      else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
  } catch { /* Keep malformed links as written. */ }
}

function archiveMarkdown(markdown, source, output, outputs) {
  let fence = '';
  return markdown.split('\n').map((line) => {
    const marker = /^ {0,3}([\u0060]{3,}|~{3,})(.*)$/u.exec(line);
    if (marker && (!fence || marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim())) {
      fence = fence ? '' : marker[1];
      return line;
    }
    if (fence || /^\s{4}|\t/u.test(line)) return line;
    return line.split(/([\u0060]+[^\u0060]*[\u0060]+)/u).map((text, index) => index % 2 ? text
      : text.replace(/(\]\(|^ {0,3}\[[^\]]+\]:[ \t]*)(<[^>\n]+>|[^\s)]+)/gu, (match, prefix, raw) => {
        const target = raw.replace(/^<|>$/gu, '');
        if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/iu.test(target)) return match;
        const [path, fragment] = target.split(/#(.*)/su);
        const replacement = outputs.get(linkTarget(source, path));
        if (!replacement) return match;
        return prefix + '<' + encodedPath(relativePath(output, replacement)) + (fragment === undefined ? '' : '#' + fragment) + '>';
      })).join('');
  }).join('\n');
}

function archive(entries, sourcePath) {
  const keepEntries = entries.flatMap(([path, bytes]) => {
    if (!/\.json$/iu.test(path) || /(?:^|\/)info\.json$/iu.test(path)) return [];
    try {
      const value = JSON.parse(decodeText(bytes));
      return keepData(value) ? [[path, value]] : [];
    } catch { return []; }
  });
  const byPath = new Map(entries);
  if (keepEntries.length) {
    const used = new Set();
    const assets = new Map();
    const notes = keepEntries.map(([path, value]) => {
      const name = typeof value.title === 'string' && value.title.trim() ? value.title : stemOf(path);
      const target = uniquePath(portableName(name) + '.md', used);
      const markdown = keep(value, path, (name) => {
        const key = linkTarget(path, name.replace(/%/gu, '%25'));
        if (!byPath.has(key)) return;
        if (!assets.has(key)) {
          const destination = 'Attachments/' + portableName(nameOf(key)).replace(/\.md$/iu, '.md.txt');
          assets.set(key, assetItem(uniquePath(destination, used), byPath.get(key)));
        }
        return assets.get(key).path;
      });
      return noteItem(target, markdown);
    });
    return [...assets.values(), ...notes];
  }

  const notes = /\.(?:md|markdown|txt)$/iu;
  if (!entries.some(([path]) => notes.test(path))) throw new Error(t('Choose a Markdown, TextBundle, or Google Keep export archive.'));
  const textPack = /\.textpack$/iu.test(sourcePath) || byPath.has('info.json') && entries.some(([path]) => /^text\.(?:md|markdown|txt)$/iu.test(path));
  const used = new Set();
  const output = new Map();
  const directories = new Map([['', '']]);
  function directory(path) {
    if (!directories.has(path)) {
      const name = portableName(nameOf(path).replace(/\.textbundle$/iu, ''));
      const prefix = directory(parentOf(path));
      directories.set(path, uniquePath([prefix, name].filter(Boolean).join('/'), used));
    }
    return directories.get(path);
  }
  for (const [source] of entries) {
    if (/(?:^|\/)info\.json$/iu.test(source) && (textPack || /\.textbundle\//iu.test(source))) continue;
    if (/\.(?:zip|textpack)$/iu.test(source)) continue;
    const isNote = notes.test(source);
    const folder = directory(parentOf(source));
    const filename = isNote
      ? portableName(textPack && /^text\.(?:md|markdown|txt)$/iu.test(source) ? stemOf(sourcePath) : stemOf(source)) + '.md'
      : portableName(nameOf(source));
    output.set(source, uniquePath([folder, filename].filter(Boolean).join('/'), used));
  }
  return entries.flatMap(([source, bytes]) => {
    const path = output.get(source);
    if (!path) return [];
    return notes.test(source) ? [noteItem(path, archiveMarkdown(decodeText(bytes), source, path, output))] : [assetItem(path, bytes)];
  }).sort((first, second) => Number(first.kind === 'note') - Number(second.kind === 'note'));
}

export function folderExport(entries) {
  const supported = /\.(?:md|markdown|txt|json|html?|png|jpe?g|gif|webp|bmp|pdf|m4a|mp3|wav|ogg|mp4|webm)$/iu;
  const used = new Set();
  const outputs = new Map();
  const files = entries.filter(({ kind, path }) => kind !== 'folder' && supported.test(path) && !path.endsWith('/info.json'))
    .sort((first, second) => first.path < second.path ? -1 : first.path > second.path ? 1 : 0);
  for (const { path } of files) {
    const note = /\.(?:md|markdown|txt|json|html?)$/iu.test(path);
    const name = note ? portableName(stemOf(path)) + '.md' : portableName(nameOf(path));
    outputs.set(path, uniquePath(name, used));
  }
  return files.map(({ path, kind, modifiedAt }) => ({
    source: path, sourceKind: kind, modifiedAt, path: outputs.get(path),
    convert(bytes) {
      const output = outputs.get(path);
      if (/\.json$/iu.test(path)) {
        let value;
        try { value = JSON.parse(decodeText(bytes)); }
        catch { return; }
        if (!keepData(value)) return;
        const markdown = keep(value, path, (name) => {
          const target = outputs.get(linkTarget(path, name.replace(/%/gu, '%25')));
          if (target && !/\.md$/iu.test(target)) return target;
        });
        return noteItem(output, markdown);
      }
      if (/\.html?$/iu.test(path)) return { ...parseExport(path, bytes)[0], path: output };
      if (/\.md$/iu.test(output)) return noteItem(output, archiveMarkdown(decodeText(bytes), path, output, outputs));
      return assetItem(output, bytes);
    },
  })).sort((first, second) => Number(first.path.endsWith('.md')) - Number(second.path.endsWith('.md')));
}

export function parseExport(source, bytes) {
  if (bytes.length > inputFileLimit) throw new Error(t('Choose an export of 2 MiB or less.'));
  if (/\.(?:zip|textpack)$/iu.test(source)) return archive(readZip(bytes), source);
  const text = decodeText(bytes);
  if (/\.enex$/iu.test(source)) return evernote(text);
  if (/\.(?:csv|tsv)$/iu.test(source)) return spreadsheet(text, /\.tsv$/iu.test(source) ? '\t' : ',');
  if (/\.json$/iu.test(source)) {
    const value = JSON.parse(text);
    const title = typeof value?.title === 'string' && value.title.trim() ? value.title : stemOf(source);
    return [noteItem(portableName(title) + '.md', keep(value, source, () => undefined))];
  }
  if (/\.html?$/iu.test(source)) {
    const dom = parseDocument(text);
    const title = DomUtils.textContent(DomUtils.findOne((node) => node.name === 'title', dom.children) ?? []).trim() || stemOf(source);
    return [noteItem(portableName(title) + '.md', markdownNote(title, {}, htmlMarkdown(text)))];
  }
  throw new Error(t('Choose an ENEX, Keep JSON, CSV, TSV, HTML, ZIP, or TextPack export.'));
}
