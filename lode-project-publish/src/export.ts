import { t } from './translate.js';
import { join } from '@tauri-apps/api/path';
import { open as chooseFolder } from '@tauri-apps/plugin-dialog';
import { exists, mkdir, open, remove } from '@tauri-apps/plugin-fs';
import type { ProjectPublishApi } from './host';
import type { PublishedSite } from './site';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const maxImageBytes = 32 * 1024 * 1024;
const maxNoteBytes = 4 * 1024 * 1024;

export async function readPublishNote(api: ProjectPublishApi, path: string, signal: AbortSignal) {
  try {
    return decoder.decode(await api.projectFiles.read(await api.projectFiles.stat(path), maxNoteBytes, signal));
  } catch (error) {
    throw new Error(t('Could not read “{path}”. {detail}', { path, detail: error instanceof Error ? error.message : String(error) }));
  }
}

export async function readSiteImage(api: ProjectPublishApi, source: string, signal: AbortSignal) {
  try {
    return await api.projectFiles.read(await api.projectFiles.stat(source), maxImageBytes, signal);
  } catch (error) {
    throw new Error(t('Could not include “{source}”. {detail}', { source, detail: error instanceof Error ? error.message : String(error) }));
  }
}

export async function createSiteFolder(parent: string, signal: AbortSignal) {
  for (let number = 1; ; number++) {
    signal.throwIfAborted();
    const path = await join(parent, number === 1 ? 'lode-site' : `lode-site-${number}`);
    if (await exists(path)) continue;
    try {
      await mkdir(path);
      return path;
    } catch (error) {
      if (!await exists(path)) throw error;
    }
  }
}

export async function writeNewFile(path: string, bytes: Uint8Array, signal: AbortSignal, created?: string[]) {
  signal.throwIfAborted();
  const file = await open(path, { createNew: true, write: true });
  created?.push(path);
  try {
    for (let offset = 0; offset < bytes.length;) {
      signal.throwIfAborted();
      const count = await file.write(bytes.subarray(offset, offset + 512 * 1024));
      if (!count) throw new Error(t('The file could not be written.'));
      offset += count;
    }
  } finally {
    await file.close();
  }
}

export async function saveSite(site: PublishedSite, api: ProjectPublishApi, signal: AbortSignal) {
  signal.throwIfAborted();
  if (api.platform === 'mobile') return api.projectPublish.saveArchive('lode-site.zip', [...site.files], [...site.images]);
  const parent = await chooseFolder({ title: t('Choose where to export the website'), directory: true, recursive: true });
  if (!parent) return;
  const destination = await createSiteFolder(parent, signal);
  const created = [destination];
  const write = async (relative: string, bytes: Uint8Array) => {
    const path = await join(destination, ...relative.split('/'));
    await writeNewFile(path, bytes, signal, created);
  };
  try {
    for (const folder of site.images.size ? ['notes', 'images'] : ['notes']) {
      signal.throwIfAborted();
      const path = await join(destination, folder);
      await mkdir(path);
      created.push(path);
    }
    for (const [source, relative] of site.images) {
      await write(relative, await readSiteImage(api, source, signal));
    }
    for (const [relative, html] of site.files) await write(relative, encoder.encode(html));
    signal.throwIfAborted();
    return join(destination, 'index.html');
  } catch (error) {
    let cleaned = true;
    for (const path of created.reverse()) {
      try { await remove(path); }
      catch { cleaned = false; }
    }
    if (cleaned) throw error;
    throw new Error(t('{detail} An incomplete export remains at {destination}.', { detail: error instanceof Error ? error.message : String(error), destination }));
  }
}
