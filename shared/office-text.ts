export type OfficeFormat = 'docx' | 'xlsx' | 'pptx';
export type OfficeLocation =
  | { kind: 'paragraph' | 'slide'; number: number }
  | { kind: 'cell'; sheet: string; address: string };
export type OfficeBlock = { location: OfficeLocation; text: string };

type FileEntry = {
  directory: false;
  filename: string;
  encrypted: boolean;
  uncompressedSize: number;
  getData(writer: WritableStream, options: { signal: AbortSignal; checkSignature: boolean }): Promise<unknown>;
};
type OfficeArchive = {
  getEntriesGenerator(): AsyncIterable<FileEntry | { directory: true }>;
  close(): Promise<void>;
};

const mib = 1024 * 1024;
const namespaces = {
  word: ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'],
  sheet: ['http://schemas.openxmlformats.org/spreadsheetml/2006/main', 'http://purl.oclc.org/ooxml/spreadsheetml/main'],
  slide: ['http://schemas.openxmlformats.org/presentationml/2006/main', 'http://purl.oclc.org/ooxml/presentationml/main'],
  drawing: ['http://schemas.openxmlformats.org/drawingml/2006/main', 'http://purl.oclc.org/ooxml/drawingml/main'],
  relationship: ['http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'http://purl.oclc.org/ooxml/officeDocument/relationships'],
  package: ['http://schemas.openxmlformats.org/package/2006/relationships'],
};
type Namespace = keyof typeof namespaces;
const matches = (node: Element, ns: Namespace, name: string) =>
  node.localName === name && namespaces[ns].includes(node.namespaceURI ?? '');
const child = (root: Element, ns: Namespace, name: string) =>
  Array.from(root.children).find((node) => matches(node, ns, name));

function* elements(root: Element, ns: Namespace, name: string) {
  for (const node of root.getElementsByTagNameNS('*', name)) {
    if (matches(node, ns, name)) yield node;
  }
}

function runText(root: Element, ns: 'word' | 'drawing') {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, (node) => {
    const element = node as Element;
    if (['p', 'del', 'moveFrom'].some((name) => matches(element, ns, name))) return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT;
  });
  const runs: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node as Element;
    if (matches(element, ns, 't')) runs.push(element.textContent ?? '');
    else if (matches(element, ns, 'tab')) runs.push('\t');
    else if (matches(element, ns, 'br') || matches(element, ns, 'cr')) runs.push('\n');
  }
  return runs.join('');
}

function cellText(root: Element) {
  const runs: string[] = [];
  for (const node of root.children) {
    if (matches(node, 'sheet', 't')) runs.push(node.textContent ?? '');
    if (matches(node, 'sheet', 'r')) runs.push(child(node, 'sheet', 't')?.textContent ?? '');
  }
  return runs.join('');
}

type PartReader = (path: string, ns: Namespace, name: string) => Promise<Element>;
type Emit = (location: OfficeLocation, text: string) => void;

function resolvePart(part: string, target: string) {
  const base = new URL(`https://office.invalid/${part.split('/').map(encodeURIComponent).join('/')}`);
  const url = new URL(target, base);
  if (url.origin !== base.origin || url.search || url.hash) throw new Error('Invalid package relationship');
  return decodeURIComponent(url.pathname.slice(1));
}

async function relationships(read: PartReader, part: string) {
  const slash = part.lastIndexOf('/') + 1;
  const path = `${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`;
  const root = await read(path, 'package', 'Relationships');
  const links = new Map<string, { type: string; target: string }>();
  for (const node of elements(root, 'package', 'Relationship')) {
    if (node.getAttribute('TargetMode') === 'External') continue;
    const id = node.getAttribute('Id');
    const target = node.getAttribute('Target');
    const type = node.getAttribute('Type')?.split('/').at(-1);
    if (id && target && type) links.set(id, { type, target });
  }
  return links;
}

function relationshipId(item: Element) {
  return namespaces.relationship.map((ns) => item.getAttributeNS(ns, 'id')).find(Boolean) ?? '';
}

function relatedPart(links: Awaited<ReturnType<typeof relationships>>, part: string, item: Element, type: string) {
  const link = links.get(relationshipId(item));
  if (!link || link.type !== type) throw new Error('Missing package relationship');
  return resolvePart(part, link.target);
}

async function readWord(read: PartReader, part: string, emit: Emit) {
  const root = await read(part, 'word', 'document');
  const body = child(root, 'word', 'body');
  if (!body) throw new Error('Missing document body');
  let number = 0;
  for (const paragraph of elements(body, 'word', 'p')) {
    emit({ kind: 'paragraph', number: ++number }, runText(paragraph, 'word'));
  }
}

async function readWorkbook(read: PartReader, part: string, emit: Emit) {
  const root = await read(part, 'sheet', 'workbook');
  const links = await relationships(read, part);
  const strings = [...links.values()].find(({ type }) => type === 'sharedStrings');
  const shared = strings
    ? Array.from(elements(await read(resolvePart(part, strings.target), 'sheet', 'sst'), 'sheet', 'si'), cellText)
    : [];
  for (const sheet of elements(root, 'sheet', 'sheet')) {
    const name = sheet.getAttribute('name') ?? '';
    // Chart sheets do not contain cells.
    if (links.get(relationshipId(sheet))?.type === 'chartsheet') continue;
    const worksheet = await read(relatedPart(links, part, sheet, 'worksheet'), 'sheet', 'worksheet');
    const data = child(worksheet, 'sheet', 'sheetData');
    if (!data) continue;
    let rowNumber = 0;
    for (const row of elements(data, 'sheet', 'row')) {
      rowNumber = Number(row.getAttribute('r')) || rowNumber + 1;
      let column = 0;
      for (const cell of elements(row, 'sheet', 'c')) {
        const address = cell.getAttribute('r');
        const type = cell.getAttribute('t');
        const value = child(cell, 'sheet', 'v')?.textContent ?? '';
        const inline = child(cell, 'sheet', 'is');
        const text = type === 's' ? (value ? shared[Number(value)] ?? '' : '') : inline ? cellText(inline)
          : type === 'b' ? (value === '1' ? 'TRUE' : value === '0' ? 'FALSE' : '') : value;
        const letters = address?.match(/^([A-Z]{1,3})[1-9]\d*$/)?.[1];
        if (letters) {
          column = 0;
          for (const char of letters) column = column * 26 + char.charCodeAt(0) - 64;
        } else column++;
        emit({ kind: 'cell', sheet: name, address: letters && address ? address : `${columnName(column)}${rowNumber}` }, text);
      }
    }
  }
}

function columnName(number: number) {
  let name = '';
  for (; number > 0; number = Math.floor((number - 1) / 26)) {
    name = String.fromCharCode(65 + (number - 1) % 26) + name;
  }
  return name;
}

async function readSlides(read: PartReader, part: string, emit: Emit) {
  const root = await read(part, 'slide', 'presentation');
  const slides = child(root, 'slide', 'sldIdLst');
  if (!slides) return;
  const links = await relationships(read, part);
  let number = 0;
  for (const item of elements(slides, 'slide', 'sldId')) {
    const slide = await read(relatedPart(links, part, item, 'slide'), 'slide', 'sld');
    const text = Array.from(elements(slide, 'drawing', 'p'), (paragraph) => runText(paragraph, 'drawing')).join('\n');
    emit({ kind: 'slide', number: ++number }, text);
  }
}

export async function extractOfficeText(zip: OfficeArchive, format: OfficeFormat, signal: AbortSignal) {
  const entries = new Map<string, FileEntry>();
  let entryCount = 0;
  let remaining = 32 * mib;
  const blocks: OfficeBlock[] = [];
  let characters = 0;
  const read: PartReader = async (path, ns, name) => {
    signal.throwIfAborted();
    const entry = entries.get(path);
    if (!entry || entry.encrypted) throw new Error('Missing or protected package part');
    const limit = Math.min(remaining, 8 * mib);
    if (entry.uncompressedSize > limit) throw new Error('Office XML exceeds the scan limit');
    const chunks: Uint8Array[] = [];
    let length = 0;
    await entry.getData(new WritableStream<Uint8Array>({
      write(chunk) {
        length += chunk.byteLength;
        if (length > limit) throw new Error('Office XML exceeds the scan limit');
        chunks.push(chunk);
      },
    }), { signal, checkSignature: true });
    remaining -= length;
    const head = chunks[0];
    const encoding = head?.[0] === 0xfe || (head?.[0] === 0 && head[1] === 60) ? 'utf-16be'
      : head?.[0] === 0xff || (head?.[0] === 60 && head[1] === 0) ? 'utf-16le' : 'utf-8';
    const decoder = new TextDecoder(encoding, { fatal: true });
    const xml = chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join('') + decoder.decode();
    if (/<!DOCTYPE/i.test(xml)) throw new Error('Office XML cannot contain a document type');
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    if (!matches(root, ns, name)) throw new Error('Invalid Office XML');
    return root;
  };
  const emit: Emit = (location, text) => {
    if (!text.trim()) return;
    characters += text.length;
    if (blocks.length === 100_000 || characters > 8_000_000) throw new Error('Office text exceeds the scan limit');
    blocks.push({ location, text });
  };
  try {
    for await (const entry of zip.getEntriesGenerator()) {
      signal.throwIfAborted();
      if (++entryCount > 10_000) throw new Error('Office package has too many parts');
      if (!entry.directory) entries.set(entry.filename, entry);
    }
    const defaults = { docx: 'word/document.xml', xlsx: 'xl/workbook.xml', pptx: 'ppt/presentation.xml' };
    const main = entries.has('_rels/.rels')
      ? [...(await relationships(read, '')).values()].find(({ type }) => type === 'officeDocument')
      : undefined;
    const part = main ? resolvePart('', main.target) : defaults[format];
    await { docx: readWord, xlsx: readWorkbook, pptx: readSlides }[format](read, part, emit);
    return blocks;
  } finally {
    await zip.close();
  }
}
