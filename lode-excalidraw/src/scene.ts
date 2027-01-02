import { t } from './translate.js';
import LZString from 'lz-string';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types';

export type Drawing = { elements: readonly ExcalidrawElement[]; appState: Partial<AppState>; files: BinaryFiles };
export type DrawingDocument = Drawing & { original: Record<string, unknown> };
export const maxDrawingBytes = 12 * 1024 * 1024;
export const isDrawing = (path: string) => /\.excalidraw(?:\.md)?$/i.test(path);
export const isDrawingNote = (path: string) => /\.excalidraw\.md$/i.test(path);

// Based on Nephrite's Excalidraw adapter (AGPL-3.0).
const drawingBlock = /^(\uFEFF?#{1,2} Drawing[\t ]*\r?\n(?:\r?\n|%%[\t ]*\r?\n)*```(compressed-json|json)[\t ]*\r?\n)([\s\S]*?)^```[\t ]*\r?$/m;
const embeddedFiles = /^#{1,2} Embedded Files[\t ]*\r?\n([\s\S]*?)(?=^#{1,2} |^%%|$(?![\s\S]))/m;
const embeddedImage = /^data:image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml);base64,/i;

export function drawingImageLinks(source: string) {
  const section = source.match(embeddedFiles)?.[1] ?? '';
  return [...section.matchAll(/^([\w-]+):[\t ]*\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/gm)]
    .map(([, id, path]) => ({ id, path: path.trim() }));
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function noteBlock(source: string) {
  const block = drawingBlock.exec(source);
  if (!block) throw new Error(t('This drawing note is missing its Drawing block.'));
  const [, opening, format, body] = block;
  return { start: block.index + opening.length, format, body, newline: opening.endsWith('\r\n') ? '\r\n' : '\n' };
}

export function writeDrawingNote(source: string, json: string) {
  const { start, format, body, newline } = noteBlock(source);
  if (json.length > maxDrawingBytes) throw new Error(t('This drawing exceeds the 12 MiB scene limit.'));
  const payload = format === 'compressed-json'
    ? LZString.compressToBase64(json)
    : json.trimEnd().replaceAll('\n', newline);
  return source.slice(0, start) + payload + newline + source.slice(start + body.length);
}

export function readDrawing(path: string, source: string): DrawingDocument {
  if (isDrawingNote(path)) {
    const { format, body } = noteBlock(source);
    if (format === 'compressed-json') {
      const compressed = body.replace(/\s/g, '');
      if (!/^[A-Za-z0-9+/]+={0,3}$/.test(compressed)) throw new Error(t('This drawing has invalid compressed data.'));
      source = LZString.decompressFromBase64(compressed) ?? '';
      if (!source) throw new Error(t('Could not decompress this drawing.'));
    } else source = body;
  }
  if (source.length > maxDrawingBytes) throw new Error(t('This drawing is too large to preview.'));

  const scene: unknown = JSON.parse(source.replace(/^\uFEFF/, ''));
  if (!object(scene) || !Array.isArray(scene.elements) || (scene.type !== undefined && scene.type !== 'excalidraw')) {
    throw new Error(t('This file does not contain an Excalidraw scene.'));
  }
  if (scene.elements.some((item) => !object(item) || typeof item.type !== 'string' || typeof item.id !== 'string')) {
    throw new Error(t('This drawing contains an invalid element.'));
  }

  const files: BinaryFiles = Object.create(null);
  if (object(scene.files)) {
    for (const [id, file] of Object.entries(scene.files)) {
      if (object(file) && typeof file.dataURL === 'string' && embeddedImage.test(file.dataURL)) {
        files[id] = file as BinaryFiles[string];
      }
    }
  }
  const appState = object(scene.appState) ? scene.appState : {};
  return { elements: scene.elements, appState, files, original: scene };
}

export function writeDrawing(serialized: string, original: Record<string, unknown> = {}, theme?: AppState['theme'],
  linkedImages?: ReadonlySet<string>) {
  const updated = JSON.parse(serialized);
  const originalFiles = object(original.files) ? original.files : {};
  const files: Record<string, unknown> = Object.create(null);
  for (const element of updated.elements) {
    if (element.type !== 'image' || typeof element.fileId !== 'string') continue;
    const id = element.fileId;
    if (!linkedImages?.has(id) && Object.hasOwn(updated.files, id)) files[id] = updated.files[id];
    else if (Object.hasOwn(originalFiles, id)) files[id] = originalFiles[id];
  }
  return JSON.stringify({
    ...original, ...updated,
    appState: { ...(object(original.appState) ? original.appState : {}), ...updated.appState, ...(theme ? { theme } : {}) },
    files,
  }, null, 2) + '\n';
}
