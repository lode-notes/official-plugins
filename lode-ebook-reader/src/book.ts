import { Uint8ArrayReader, ZipReader } from '@zip.js/zip.js/index-native.js';
import { EPUB } from '../vendor/epub.js';
import * as CFI from '../vendor/epubcfi.js';
import { t } from './translate.js';

export const bookLimit = 64 * 1024 * 1024;
const resourceLimit = 8 * 1024 * 1024;
const decoder = new TextDecoder();
const bookOrigin = 'https://book.invalid';
const raster = new Map([['png', 'image/png'], ['jpeg', 'image/jpeg'], ['jpg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp']]);

export function archiveLink(href: string, base: string) {
  try {
    const url = new URL(href, `${bookOrigin}/${base.split('/').map(encodeURIComponent).join('/')}`);
    if (url.origin === bookOrigin && !/^(?:[a-z][\w+.-]*:|\/\/)/iu.test(href.trim())) {
      return { path: decodeURIComponent(url.pathname.slice(1)), fragment: decodeURIComponent(url.hash.slice(1)) };
    }
  } catch { /* Invalid links aren't navigable. */ }
}

export async function readBook(bytes: Uint8Array, signal: AbortSignal) {
  signal.throwIfAborted();
  if (bytes.byteLength > bookLimit) throw new Error(t('This EPUB exceeds the 64 MiB reader limit.'));
  const zip = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false });
  try {
    const entries = new Map();
    let count = 0;
    for await (const entry of zip.getEntriesGenerator()) {
      signal.throwIfAborted();
      if (++count > 10_000) throw new Error(t('This EPUB contains too many files.'));
      if (!entry.directory && !entries.has(entry.filename)) entries.set(entry.filename, entry);
    }
    async function read(path: string) {
      signal.throwIfAborted();
      const entry = entries.get(path);
      if (!entry) return null;
      if (entry.encrypted) throw new Error(t('This EPUB contains encrypted content.'));
      if (entry.uncompressedSize > resourceLimit) throw new Error(t('An EPUB resource exceeds the 8 MiB limit.'));
      const parts: Uint8Array<ArrayBuffer>[] = [];
      let size = 0;
      await entry.getData(new WritableStream<Uint8Array>({
        write(chunk) {
          size += chunk.length;
          if (size > resourceLimit) throw new Error(t('An EPUB resource exceeds the 8 MiB limit.'));
          parts.push(new Uint8Array(chunk));
        },
      }), { signal, checkSignature: true });
      return new Blob(parts);
    }
    const loadText = async (path: string) => {
      const blob = await read(path);
      return blob ? decoder.decode(await blob.arrayBuffer()) : null;
    };
    const encryption = await loadText('META-INF/encryption.xml');
    if (encryption) {
      const xml = new DOMParser().parseFromString(encryption, 'application/xml');
      const methods = [...xml.getElementsByTagNameNS('*', 'EncryptionMethod')];
      if (xml.querySelector('parsererror') || !methods.length || methods.some((node) =>
        !['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'].includes(node.getAttribute('Algorithm') ?? ''))) {
        throw new Error(t('This EPUB is protected. The reader supports DRM-free books.'));
      }
    }
    const book = new EPUB({
      // Ignore optional font obfuscation metadata: this reader uses Lode's fonts.
      loadText: (path: string) => path === 'META-INF/encryption.xml' ? null : loadText(path),
      loadBlob: read,
      getSize: (path: string) => entries.get(path)?.uncompressedSize ?? 0,
    });
    await book.init();
    signal.throwIfAborted();
    if (!book.sections.length) throw new Error(t('This EPUB has no readable chapters.'));
    const sections = book.sections as { id: string; cfi: string }[];
    return {
      book, sections, loadText,
      async image(path: string) {
        const type = raster.get(path.split('.').at(-1)?.toLowerCase() ?? '');
        const blob = type && await read(path);
        return blob ? new Blob([blob], { type }) : undefined;
      },
      close() { book.destroy(); return zip.close(); },
    };
  } catch (error) {
    await zip.close();
    throw error;
  }
}

export type OpenBook = Awaited<ReturnType<typeof readBook>>;
export type TocItem = { label: string; href: string | null; subitems?: TocItem[] };

export function contents(book: OpenBook) {
  const rows: { label: string; path: string; fragment: string; depth: number }[] = [];
  const byPath = new Set(book.sections.map(({ id }) => id));
  function visit(items: readonly TocItem[], depth: number) {
    for (const { label, href, subitems } of items) {
      if (href) {
        const link = archiveLink(href, '');
        if (link && byPath.has(link.path)) rows.push({ label: label || link.path, ...link, depth });
      }
      if (subitems && depth < 32) visit(subitems, depth + 1);
    }
  }
  visit(book.book.toc ?? [], 0);
  return rows.length ? rows : book.sections.map(({ id }, index) => ({
    label: t('Chapter {number}', { number: index + 1 }), path: id, fragment: '', depth: 0,
  }));
}

export function cfiAt(section: { cfi: string }, start: Text, from = 0, end = start, to = from) {
  const range = start.ownerDocument.createRange();
  range.setStart(start, from);
  range.setEnd(end, to);
  return CFI.joinIndir(section.cfi, CFI.fromRange(range));
}

export function resolveCfi(book: OpenBook, locator: string) {
  if (locator.length > 4_096 || !CFI.isCFI.test(locator)) return;
  try {
    const resolved = book.book.resolveCFI(locator);
    if (book.sections[resolved.index]) return resolved as { index: number; anchor(doc: Document): Range };
  } catch { /* The link no longer identifies a chapter in this edition. */ }
}
