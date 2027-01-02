import { t } from './translate.js';
import type { PluginProjectFile, PluginProjectFiles, TrustedPluginDesktop } from '@lode/plugin-sdk';
import { maxDrawingBytes, writeDrawingNote } from './scene.ts';

const mimeType = 'application/json';

export type DrawingFile = { file: PluginProjectFile; bytes: Uint8Array<ArrayBuffer> };
export type DrawingNote = { path: string; markdown: string };

function drawingBytes(json: string) {
  const bytes = new TextEncoder().encode(json);
  if (bytes.byteLength > maxDrawingBytes) throw new Error(t('This drawing exceeds the 12 MiB file limit. Remove some images and try again.'));
  return bytes;
}

export function sceneFile(json: string, name: string) {
  return new File([drawingBytes(json)], name, { type: mimeType });
}

export async function replaceDrawingNote(notes: TrustedPluginDesktop['notes'], source: DrawingNote, json: string) {
  if (!notes?.update) throw new Error(t('This Lode build cannot update drawing notes. Use Save a copy.'));
  const markdown = writeDrawingNote(source.markdown, json);
  drawingBytes(markdown);
  await notes.update(source.path, source.markdown, markdown);
  return { path: source.path, markdown };
}

export async function replaceDrawing(
  files: Pick<PluginProjectFiles, 'read' | 'replace'> | undefined,
  source: DrawingFile,
  json: string,
  signal: AbortSignal,
): Promise<DrawingFile> {
  if (!files?.replace) throw new Error(t('This Lode build cannot replace drawings. Use Save a copy.'));
  const bytes = drawingBytes(json);
  // Some sync tools preserve file timestamps. Check the bytes before handing
  // the write to Lode's version-checked replacement.
  const disk = await files.read(source.file, maxDrawingBytes, signal);
  if (disk.length !== source.bytes.length || !disk.every((byte, index) => byte === source.bytes[index])) {
    throw new Error(t('The drawing changed on disk. Save a copy or reload the drawing before saving.'));
  }
  signal.throwIfAborted();
  const file = await files.replace(source.file, new Blob([bytes], { type: mimeType }), signal);
  return { file, bytes };
}
