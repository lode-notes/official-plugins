<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { CanvasMountContext, VisualWorkspaceHost } from './host';
  import SpatialView from './SpatialView.svelte';

  let { host, context, onedit, editError = '' }: {
    host: VisualWorkspaceHost; context: CanvasMountContext; onedit?: () => void; editError?: string;
  } = $props();
  const { path, embedded, open, navigate, copy, onLayout } = untrack(() => context);
  let files = $state.raw(new Set<string>());
  let fileRevision = $state(0);
  onDestroy(untrack(() => host.watchCanvas((snapshot) => {
    files = new Set(snapshot.files);
    fileRevision = snapshot.revision;
  })));

  let canvas = $state.raw<Awaited<ReturnType<VisualWorkspaceHost['readCanvas']>>>();
  let error = $state('');
  let revision = $state(0);
  let exportError = $state('');
  let root = $state<HTMLDivElement>();
  let imagePath = $state('');
  let imageUrl = $state('');
  let imageError = $state('');
  const cards = $derived(new Map(canvas?.nodes.map((node) => [node.id, node] as const)));

  $effect(() => {
    const file = path;
    void revision;
    void fileRevision;
    const controller = new AbortController();
    canvas = undefined;
    error = '';
    exportError = '';
    imagePath = '';
    void host.readCanvas(file, controller.signal).then((scene) => {
      if (!controller.signal.aborted) canvas = scene;
    }).catch((failure) => {
      if (!controller.signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    });
    return () => controller.abort();
  });

  $effect(() => { void canvas; void error; onLayout?.(); });

  $effect(() => {
    const source = imagePath;
    const type = host.imageType(source);
    imageUrl = imageError = '';
    if (!type || !files.has(source)) return;
    const controller = new AbortController();
    let url = '';
    void host.canvasImage(source, controller.signal).then((image) => {
      if (!controller.signal.aborted) imageUrl = url = URL.createObjectURL(image);
    }).catch(() => { if (!controller.signal.aborted) imageError = 'Image preview unavailable'; });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  });

  function webLink(value: string) {
    try { return /^https?:$/.test(new URL(value).protocol) && /^https?:\/\//i.test(value); }
    catch { return false; }
  }

  function formatCard(text: string) {
    try { return host.renderMarkdown(text); }
    catch { return undefined; }
  }

  async function saveCopy() {
    exportError = '';
    try { await host.saveCanvas(path); }
    catch (failure) { exportError = failure instanceof Error ? failure.message : String(failure); }
  }

  $effect(() => {
    const surface = root;
    if (!surface) return;
    function follow(event: MouseEvent) {
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('.canvas-markdown a') : null;
      if (!anchor) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'auxclick') return;
      const { kind, target } = anchor.dataset;
      if (target && (kind === 'wiki' || kind === 'link')) navigate({ wiki: kind === 'wiki', from: path, target });
    }
    surface.addEventListener('click', follow);
    surface.addEventListener('auxclick', follow);
    return () => {
      surface.removeEventListener('click', follow);
      surface.removeEventListener('auxclick', follow);
    };
  });
</script>

<div class="preview" class:embedded bind:this={root}>
  <header>
    <h2>{host.fileName(path)}</h2>
    {#if embedded}
      <button class="secondary" onclick={() => open(path)}>Open canvas</button>
    {:else}
      {#if canvas}<span class="muted">{canvas.nodes.length} cards</span>{/if}
      {#if copy}<button class="secondary" onclick={() => copy?.(host.canvasEmbedLink(path))}>Copy embed link</button>{/if}
      <button class="secondary" onclick={() => revision++}>Reload canvas</button>
      <button class="secondary" onclick={saveCopy}>Save a copy</button>
      {#if onedit}<button class="secondary" onclick={onedit}>Edit canvas</button>{/if}
    {/if}
  </header>
  {#if exportError || editError}<p role="alert">{exportError || editError}</p>{/if}
  {#if error}
    <p role="alert">Could not preview canvas. {error}</p>
  {:else if !canvas}
    <p class="muted" role="status">Loading canvas…</p>
  {:else}
    {#if canvas.skipped}<p class="muted" role="status">{canvas.skipped} skipped (invalid or unsupported).</p>{/if}
    {#if canvas.nodes.length}
      <SpatialView label={`${host.fileName(path)} preview`} nodes={canvas.nodes} edges={canvas.edges} wheelZoom={!embedded}>
        {#snippet card(id)}
          {@const node = cards.get(id)}
          {#if node}
            <div class="canvas-card" class:group={node.type === 'group'} style:--card-color={node.color ?? 'var(--line)'}>
              {#if node.type === 'group'}
                <strong>{node.text || 'Group'}</strong>
              {:else if node.type === 'text'}
                {@const html = formatCard(node.text)}
                <div class="canvas-markdown" data-spatial-scroll>{#if html === undefined}{node.text}{:else}{@html html}{/if}</div>
              {:else if node.type === 'file'}
                {@const found = host.safeRelative(node.text) && files.has(node.text)}
                <small>Project file</small>
                <strong>{host.isMarkdown(node.text) ? host.noteTitle(node.text) : host.fileName(node.text)}{node.subpath ?? ''}</strong>
                {#if found}
                  <div class="actions">
                    <button class="secondary" title={node.text} onclick={() => open(node.text, node.subpath)}>Open file</button>
                    {#if host.imageType(node.text)}
                      <button class="secondary" onclick={() => imagePath = imagePath === node.text ? '' : node.text}>
                        {imagePath === node.text ? 'Hide image' : 'Show image'}
                      </button>
                    {/if}
                  </div>
                  {#if imagePath === node.text}
                    {#if imageUrl}<img src={imageUrl} alt={host.fileName(node.text)} onerror={() => { imageUrl = ''; imageError = 'Image preview unavailable'; }} />
                    {:else}<small>{imageError || 'Loading image…'}</small>{/if}
                  {/if}
                {:else}<small>File not found in this project</small>{/if}
              {:else}
                <small>Web link</small>
                <strong>{node.text}</strong>
                {#if webLink(node.text)}<button class="secondary" onclick={() => navigate({ target: node.text, wiki: false })}>Open link</button>{/if}
              {/if}
            </div>
          {/if}
        {/snippet}
      </SpatialView>
    {:else}<p class="muted">No cards to show.</p>{/if}
  {/if}
</div>

<style>
  :global(.visual-canvas-host) { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  .preview { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 12px; }
  .embedded { height: clamp(255px, 39vh, 385px); overflow: hidden; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; }
  .embedded h2 { padding: 0; border: 0; }
  .embedded header button { min-height: 28px; }
  header, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
  header h2 { font-size: 1.05rem; overflow-wrap: anywhere; }
  header h2, p { margin: 0; }
  header button:first-of-type { margin-left: auto; }
  .canvas-card { position: relative; z-index: 2; width: 100%; height: 100%; overflow: hidden; display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
    border: 2px solid var(--card-color); border-radius: 9px; background: var(--surface); padding: 10px; overflow-wrap: anywhere; }
  .canvas-card.group { z-index: 0; background: color-mix(in srgb, var(--card-color) 14%, transparent); }
  .canvas-card strong { max-width: 100%; }
  .canvas-card small { color: var(--muted); }
  .canvas-card img { min-height: 0; max-width: 100%; object-fit: contain; }
  .canvas-markdown { width: 100%; min-height: 0; overflow: auto; overscroll-behavior: contain; cursor: text; user-select: text; }
  .canvas-markdown :global(:first-child) { margin-top: 0; }
</style>
