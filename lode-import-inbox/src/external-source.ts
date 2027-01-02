import { t } from './translate.js';
import type { PluginProjectFile, PluginProjectFiles } from '../../shared/project-host';

export interface ExternalFolder {
  id: string;
  name: string;
}

export interface SavedMounts {
  request(access: 'read', options: { outsideProject: boolean }): Promise<ExternalFolder | null>;
  open(id: string): Promise<SavedMount>;
}

interface SavedMount {
  access: 'read' | 'read-write';
  listFiles?(offset: number, limit: number): Promise<{ files: readonly PluginProjectFile[]; nextOffset: number | null }>;
  stat?(path: string): Promise<PluginProjectFile>;
  read(path: string): Promise<Uint8Array<ArrayBuffer>>;
  close(): void;
}

export const externalFileLimit = 16 * 1024 * 1024;
const changed = () => t('The source file changed. Scan again and review the new version.');

export async function openExternalSource(mounts: SavedMounts, id: string, signal: AbortSignal) {
  const mount = await mounts.open(id);
  if (signal.aborted || mount.access !== 'read' || !mount.listFiles || !mount.stat) {
    mount.close();
    signal.throwIfAborted();
    throw new Error(t('Choose a read-only external folder in a Lode build that supports external inboxes.'));
  }
  const { stat, listFiles } = mount;
  const source: Pick<PluginProjectFiles, 'list' | 'stat' | 'read'> & { close(): void } = {
    async list(_folder, signal) {
      const files = new Map<string, PluginProjectFile>();
      let offset: number | null = 0;
      while (offset !== null) {
        signal?.throwIfAborted();
        const page = await listFiles(offset, 200);
        for (const file of page.files) files.set(file.path, file);
        offset = page.nextOffset;
      }
      signal?.throwIfAborted();
      return [...files.values()];
    },
    stat,
    async read(file, maxBytes, signal) {
      signal?.throwIfAborted();
      if ((await stat(file.path)).stamp !== file.stamp) throw new Error(changed());
      signal?.throwIfAborted();
      const bytes = await mount.read(file.path);
      signal?.throwIfAborted();
      if (bytes.length > maxBytes || bytes.length !== file.size || (await stat(file.path)).stamp !== file.stamp) {
        throw new Error(changed());
      }
      signal?.throwIfAborted();
      return bytes;
    },
    close: () => mount.close(),
  };
  return source;
}
