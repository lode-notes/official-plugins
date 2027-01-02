import { t } from './translate.js';
import { readPublishNote, readSiteImage } from './export';
import type { ProjectPublishApi } from './host';
import reloadScript from './live-preview.js?raw';
import { buildSite } from './site';
import type { PublishedSite, PublishOptions } from './site';

const maxSnapshotBytes = 64 * 1024 * 1024;

export async function previewSnapshot(site: Pick<PublishedSite, 'files' | 'images'>, api: ProjectPublishApi, signal: AbortSignal) {
  const revision = crypto.randomUUID();
  const encoder = new TextEncoder();
  const body: Uint8Array<ArrayBuffer>[] = [];
  const manifest: [string, number][] = [];
  const stopped = t('Live preview stopped').replace(/[&"<>]/g, (character) =>
    ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[character]!);
  let size = 0;
  function add(path: string, bytes: Uint8Array<ArrayBuffer>) {
    size += bytes.byteLength;
    if (size > maxSnapshotBytes) throw new Error(t('The live preview exceeds 64 MiB. Select fewer notes or turn off images.'));
    body.push(bytes);
    manifest.push([path, bytes.byteLength]);
  }
  for (const [path, content] of site.files) {
    signal.throwIfAborted();
    const prefix = path.startsWith('notes/') ? '../' : './';
    add(path, encoder.encode(path.endsWith('.html') ? content
      .replace("default-src 'none';", "default-src 'none'; connect-src 'self';")
      .replace('</head>', () => `<script defer src="${prefix}live-preview.js?${revision}" data-stopped="${stopped}"></script>\n</head>`) : content));
  }
  add('live-preview.js', encoder.encode(reloadScript));
  add('preview-revision', encoder.encode(revision));
  for (const [source, path] of site.images) add(path, await readSiteImage(api, source, signal));
  signal.throwIfAborted();
  return new Blob([JSON.stringify(manifest) + '\n', ...body]).arrayBuffer();
}

function unavailableSite(message: string, escape: (value: string) => string) {
  return { files: new Map([['index.html', `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; base-uri 'none'">
<title>${escape(t('Live preview unavailable'))}</title></head><body>
<h1>${escape(t('Live preview unavailable'))}</h1><p>${escape(message)}</p></body></html>`]]), images: new Map<string, string>() };
}

export function browserPreview(api: ProjectPublishApi) {
  const host = api.projectPublish;
  if (!host.livePreview) return;
  const transport = host.livePreview;
  let dispose: (() => void) | undefined;
  let publishing: Promise<unknown> = Promise.resolve();

  async function stop() {
    if (!dispose) return;
    dispose();
    dispose = undefined;
    await publishing.catch(() => {});
    await transport.stop();
  }
  api.signal.addEventListener('abort', () => { void stop().catch(() => {}); }, { once: true });

  return {
    get running() { return !!dispose; },
    stop,
    open: transport.open,
    async start(options: PublishOptions) {
      await stop();
      api.signal.throwIfAborted();
      const controller = new AbortController();
      const { signal } = controller;
      let previous = new Map<string, string | undefined>();
      let timer: ReturnType<typeof setTimeout>;
      let unwatch: (() => void) | undefined;
      dispose = () => {
        controller.abort();
        clearTimeout(timer);
        unwatch?.();
      };
      const send = async (snapshot: Pick<PublishedSite, 'files' | 'images'>, current = () => true) => {
        const bytes = await previewSnapshot(snapshot, api, signal);
        signal.throwIfAborted();
        if (current()) await transport.replace(bytes);
      };
      try {
        publishing = buildSite({ ...options, host, signal, readNote: async (path) => {
          const source = await readPublishNote(api, path, signal);
          previous.set(path, source);
          return source;
        } }).then((site) => send(site));
        await publishing;
        signal.throwIfAborted();
        await transport.open();
        signal.throwIfAborted();
      } catch (failure) {
        await stop().catch(() => {});
        throw failure;
      }

      const selected = new Set(options.paths);
      let version = 0;
      unwatch = api.notes.watchIndex(({ notes, documents }) => {
        const drafts = new Map(documents.filter(({ path }) => selected.has(path)).map(({ path, source }) => [path, source]));
        const sources = new Map(notes.filter(({ path }) => selected.has(path)).map(({ path }) => [path, drafts.get(path)]));
        if (previous.size === sources.size && [...sources].every(([path, source]) => previous.has(path) && previous.get(path) === source)) return;
        previous = sources;
        const next = ++version;
        clearTimeout(timer);
        timer = setTimeout(() => {
          publishing = publishing.then(async () => {
            if (signal.aborted || next !== version) return;
            try {
              const changed = await buildSite({ ...options, paths: [...sources.keys()], host, signal,
                readNote: async (path) => sources.get(path) ?? readPublishNote(api, path, signal),
              });
              if (next === version) await send(changed, () => next === version);
            } catch (failure) {
              if (signal.aborted || next !== version) return;
              const message = failure instanceof Error ? failure.message : String(failure);
              await send(unavailableSite(message, host.escape), () => next === version);
            }
          }).catch((failure) => {
            if (!signal.aborted) transport.notify(`Live preview could not update. ${failure instanceof Error ? failure.message : String(failure)}`);
          });
        }, 350);
      });
      transport.notify(t('Live preview is open in your browser.'));
    },
  };
}

export type BrowserPreview = ReturnType<typeof browserPreview>;
