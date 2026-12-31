import { Uint8ArrayReader, ZipReader } from '@zip.js/zip.js';
import { extractOfficeText as readOfficeArchive, type OfficeFormat } from '../../shared/office-text';
export type { OfficeFormat, OfficeLocation } from '../../shared/office-text';

export function extractOfficeText(bytes: Uint8Array, format: OfficeFormat, signal: AbortSignal) {
  return readOfficeArchive(new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false }), format, signal);
}
