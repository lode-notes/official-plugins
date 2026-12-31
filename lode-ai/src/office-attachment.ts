import { Uint8ArrayReader, ZipReader } from '@zip.js/zip.js';
import { extractOfficeText, type OfficeLocation } from '../../shared/office-text';
import { utf8Size } from './ai-context';

export type OfficeAttachment = { label: string; markdown: string; truncated: boolean };
type Translate = (message: string, values?: Record<string, string>) => string;
const textLimit = 16 * 1024;
export const officeFileAccept = '.docx,.xlsx,.pptx';

function locationLabel(location: OfficeLocation, t: Translate) {
  if (location.kind === 'cell') return `${location.sheet}!${location.address}`;
  return location.kind === 'paragraph' ? t('Paragraph {number}', { number: String(location.number) })
    : t('Slide {number}', { number: String(location.number) });
}

export async function readOfficeAttachment(file: File, signal: AbortSignal, t: Translate): Promise<OfficeAttachment> {
  const format = file.name.split('.').at(-1)?.toLowerCase();
  if (format !== 'docx' && format !== 'xlsx' && format !== 'pptx') {
    throw new Error(t('Choose a Word, Excel, or PowerPoint file (.docx, .xlsx, or .pptx).'));
  }
  if (file.size > 20 * 1024 * 1024 || utf8Size(file.name) > 1024) {
    throw new Error(t('Choose an Office file under 20 MiB with a shorter name.'));
  }
  let blocks;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal.throwIfAborted();
    blocks = await extractOfficeText(new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false }), format, signal);
  } catch (problem) {
    signal.throwIfAborted();
    throw new Error(t('This Office file could not be read. It may be protected, damaged, or too large.'), { cause: problem });
  }
  signal.throwIfAborted();
  if (!blocks.length) throw new Error(t('This Office file contains no readable text.'));

  const encoder = new TextEncoder();
  const excerpts: string[] = [];
  let remaining = textLimit;
  for (const { location, text } of blocks) {
    const excerpt = `${excerpts.length ? '\n\n' : ''}${locationLabel(location, t)}: ${text.trim()}`;
    const encoded = encoder.encode(excerpt.slice(0, remaining + 1));
    if (encoded.length > remaining) {
      const tail = new TextDecoder().decode(encoded.subarray(0, remaining), { stream: true });
      return { label: file.name, markdown: excerpts.join('') + tail, truncated: true };
    }
    excerpts.push(excerpt);
    remaining -= encoded.length;
  }
  return { label: file.name, markdown: excerpts.join(''), truncated: false };
}
