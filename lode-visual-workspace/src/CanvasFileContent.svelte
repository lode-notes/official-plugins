<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { CanvasMountContext, VisualWorkspaceHost } from './host';

  let { host, context, path, subpath = '', onediting, background = false }: {
    host: VisualWorkspaceHost; context: CanvasMountContext; path: string; subpath?: string;
    onediting?: (editing: boolean) => void; background?: boolean;
  } = $props();
  const t = (message: string) => host.t?.(message) ?? message;
  let visible = $state(false);
  let source = $state<string | undefined | null>(null);
  let url = $state('');
  let loadMedia = $state(false);
  let error = $state('');
  let saving = $state(false);
  let draft = $state.raw<{ source: string; replace(value: string): string }>();
  let markdown = $state('');
  const note = $derived(source == null ? undefined : host.canvasNote?.(source, subpath));
  const noteCard = $derived(Boolean(host.watchCanvasNote && host.isMarkdown(path)));
  const image = $derived(host.imageType(path));
  const media = $derived(host.mediaKind?.(path));
  onDestroy(() => { if (draft) onediting?.(false); });

  function observe(element: HTMLElement) {
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer.observe(element);
    return { destroy: () => observer.disconnect() };
  }

  $effect(() => {
    if (!visible || !noteCard) return;
    const controller = new AbortController();
    const stop = host.watchCanvasNote?.(path, controller.signal, (value) => { source = value; });
    return () => { controller.abort(); stop?.(); };
  });

  $effect(() => {
    if (!(visible && image) && !loadMedia) return;
    const controller = new AbortController();
    let resource: string | undefined;
    const loading = image ? host.canvasImage(path, controller.signal).then((blob) => {
      if (!controller.signal.aborted) return URL.createObjectURL(blob);
    }) : host.canvasMedia?.(path, controller.signal);
    void loading?.then((result) => {
      if (controller.signal.aborted) {
        if (result?.startsWith('blob:')) URL.revokeObjectURL(result);
        return;
      }
      resource = result;
      url = result ?? '';
      if (!result) error = t('Media preview unavailable');
    }).catch(() => {
      if (!controller.signal.aborted) error = t('Media preview unavailable');
    });
    return () => {
      controller.abort();
      if (resource?.startsWith('blob:')) URL.revokeObjectURL(resource);
      url = '';
    };
  });

  function follow(event: MouseEvent) {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const { kind, target } = link.dataset;
    if (event.type === 'click' && target && (kind === 'wiki' || kind === 'link')) {
      context.navigate({ target, wiki: kind === 'wiki', from: path });
    }
  }

  function edit() {
    if (!note || source == null) return;
    draft = { source, replace: note.replace };
    markdown = note.markdown;
    error = '';
    onediting?.(true);
  }

  function cancel() {
    draft = undefined;
    error = '';
    onediting?.(false);
  }

  async function save() {
    if (!draft || !host.updateCanvasNote || saving) return;
    saving = true;
    error = '';
    try {
      const next = draft.replace(markdown);
      await host.updateCanvasNote(path, draft.source, next);
      source = next;
      cancel();
    } catch (failure) {
      error = failure instanceof Error ? failure.message : t('Could not save the note.');
    } finally { saving = false; }
  }

  function saveShortcut(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    event.stopPropagation();
    void save();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (delegates native anchor activation) -->
<div class="file-content" class:background use:observe onclick={follow} onauxclick={follow}>
  {#if background}
    {#if image && url}<img src={url} alt="" />{/if}
  {:else if draft}
    <textarea aria-label={t('Note Markdown')} rows="4" bind:value={markdown} disabled={saving}
      onkeydown={saveShortcut}></textarea>
    <button type="button" class="secondary" onclick={save} disabled={saving}>{t('Save note')}</button>
    <button type="button" class="secondary" onclick={cancel} disabled={saving}>{t('Cancel')}</button>
  {:else if noteCard}
    {#if note}
      {#if onediting && host.updateCanvasNote}
        <button type="button" class="secondary edit" onclick={edit}>{t('Edit note')}</button>
      {/if}
      <div class="note-content">{@html note.html}</div>
    {:else}
      <small>{source === null ? t('Loading note…') : source === undefined
        ? t('Note preview unavailable') : t('Heading or block not found')}</small>
    {/if}
  {:else if image && url}
    <img src={url} alt={host.fileName(path)} onerror={() => { error = t('Media preview unavailable'); }} />
  {:else if media && url}
    {#if media === 'audio'}
      <audio controls preload="metadata" src={url} onerror={() => { error = t('Media preview unavailable'); }}></audio>
    {:else}
      <!-- svelte-ignore a11y_media_has_caption (the user's local file may contain its own captions) -->
      <video controls playsinline preload="metadata" src={url} onerror={() => { error = t('Media preview unavailable'); }}></video>
    {/if}
  {:else if media && !loadMedia}
    <button type="button" class="secondary" onclick={() => { loadMedia = true; }}>
      {media === 'audio' ? t('Load audio') : t('Load video')}
    </button>
  {:else if (image || loadMedia) && !error}
    <small>{t('Loading media…')}</small>
  {/if}
  {#if error && !background}<small role="alert">{error}</small>{/if}
</div>

<style>
  .file-content, textarea, audio, video { width: 100%; }
  .file-content { min-height: 12px; }
  .background { position: absolute; inset: 0; pointer-events: none; }
  .background img { width: 100%; height: 100%; max-height: none; object-fit: cover; }
  .note-content :global(:first-child) { margin-top: 0; }
  .note-content :global(:last-child) { margin-bottom: 0; }
  .note-content :global(pre) { overflow: auto; }
  .edit, textarea { margin-bottom: 6px; }
  img, video { display: block; max-width: 100%; max-height: 180px; object-fit: contain; }
  small[role='alert'] { display: block; }
</style>
