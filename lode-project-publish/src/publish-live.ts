import { join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { remove, rename } from '@tauri-apps/plugin-fs';
import { createSiteFolder, readPublishNote, writeNewFile } from './export';
import type { ProjectPublishApi } from './host';
import { previewSnapshot } from './preview';
import { buildSite, type PublishOptions } from './site';
import { t } from './translate.js';

export function livePublisher(api: ProjectPublishApi) {
  let session: AbortController | undefined;
  let pending: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout>;

  async function stop() {
    session?.abort();
    session = undefined;
    clearTimeout(timer);
    await pending?.catch(() => {});
  }
  api.signal.addEventListener('abort', () => { void stop(); }, { once: true });

  return {
    get running() { return !!session; },
    stop,
    async start(options: PublishOptions) {
      const parent = await open({ title: t('Start live publishing'), directory: true, recursive: true });
      if (!parent) return;
      const directory = await createSiteFolder(parent, api.signal);
      const snapshot = await join(directory, 'site.snapshot');
      const staging = await join(directory, 'site.next');
      await stop();
      api.signal.throwIfAborted();
      const controller = new AbortController();
      session = controller;
      const { signal } = controller;
      let fingerprint: string | undefined;
      let images: string[] = [];
      let published = false;
      let indexed = new Set(options.paths);
      const unwatch = api.notes.watchIndex(({ notes }) => {
        indexed = new Set(notes.map(({ path }) => path));
      });
      signal.addEventListener('abort', unwatch, { once: true });
      async function revision(paths: readonly string[]) {
        const versions = [];
        for (let offset = 0; offset < paths.length; offset += 16) {
          signal.throwIfAborted();
          versions.push(...await Promise.all(paths.slice(offset, offset + 16).map(async (path) => {
            const { size, stamp } = await api.projectFiles.stat(path);
            return [path, size, stamp];
          })));
        }
        return JSON.stringify(versions);
      }

      async function update(initial = false) {
        try {
          signal.throwIfAborted();
          const paths = options.paths.filter((path) => indexed.has(path));
          const notesBefore = await revision(paths);
          const previousImages = await revision(images).catch(() => undefined);
          if (fingerprint === JSON.stringify([notesBefore, previousImages])) return;
          const site = await buildSite({ ...options, paths, liveQueries: true, host: api.projectPublish, signal,
            readNote: (path) => readPublishNote(api, path, signal),
          });
          const nextImages = [...site.images.keys()];
          const imagesBefore = await revision(nextImages);
          const bytes = await previewSnapshot(site, api, signal);
          if (notesBefore !== await revision(paths) || imagesBefore !== await revision(nextImages)) {
            throw new Error(t('Live preview unavailable'));
          }
          signal.throwIfAborted();
          await writeNewFile(staging, new Uint8Array(bytes), signal);
          signal.throwIfAborted();
          await rename(staging, snapshot);
          published = true;
          images = nextImages;
          fingerprint = JSON.stringify([notesBefore, imagesBefore]);
        } catch (failure) {
          await remove(staging).catch(() => {});
          if (signal.aborted) return;
          fingerprint = undefined;
          if (published) {
            await remove(snapshot);
            published = false;
          }
          if (initial) throw failure;
        }
      }

      function schedule() {
        if (signal.aborted) return;
        timer = setTimeout(() => {
          pending = update().catch(() => {}).finally(schedule);
        }, 1500);
      }
      try {
        pending = update(true);
        await pending;
        signal.throwIfAborted();
        schedule();
        return snapshot;
      } catch (failure) {
        if (session === controller) await stop();
        if (!published) await remove(directory).catch(() => {});
        throw failure;
      }
    },
  };
}

export type LivePublisher = ReturnType<typeof livePublisher>;
