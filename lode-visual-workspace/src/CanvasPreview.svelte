<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { CanvasMountContext, ProjectFiles, VisualWorkspaceHost } from './host';
  import { field, openCanvasDraft } from './canvas-document';
  import SpatialView from './SpatialView.svelte';
  import CanvasFileContent from './CanvasFileContent.svelte';
  import { openCanvasPng } from './CanvasPng.svelte';

  let { host, context, files: projectFiles, onedit, editError = '' }: {
    host: VisualWorkspaceHost; context: CanvasMountContext; files?: ProjectFiles; onedit?: () => void; editError?: string;
  } = $props();
  const t = (message: string) => host.t?.(message) ?? message;
  const { path, embedded, open, navigate, copy, onLayout } = untrack(() => context);
  let files = $state.raw(new Set<string>());
  let fileRevision = $state(0);
  onDestroy(untrack(() => host.watchCanvas((snapshot) => {
    files = new Set(snapshot.files);
    fileRevision = snapshot.revision;
  })));

  let canvas = $state.raw<Awaited<ReturnType<VisualWorkspaceHost['readCanvas']>>>();
  let backgrounds = $state.raw(new Map<string, string>());
  let error = $state('');
  let revision = $state(0);
  let exportError = $state('');
  let root = $state<HTMLDivElement>();
  let spatial = $state<ReturnType<typeof SpatialView>>();
  const cards = $derived(new Map(canvas?.nodes.map((node) => [node.id, node] as const)));

  $effect(() => {
    const file = path;
    void revision;
    void fileRevision;
    const controller = new AbortController();
    const source = projectFiles;
    canvas = undefined;
    backgrounds = new Map();
    error = '';
    exportError = '';
    void host.readCanvas(file, controller.signal).then(async (scene) => {
      if (controller.signal.aborted) return;
      // The preview bridge supplies layout and text; group artwork comes from the Canvas file.
      if (source && scene.nodes.some(({ type }) => type === 'group')) {
        const draft = await openCanvasDraft(source, file, controller.signal).catch(() => undefined);
        if (draft && !controller.signal.aborted) backgrounds = new Map(draft.scene.cards
          .filter(({ type, background }) => type === 'group' && field(background))
          .map(({ id, background }) => [id, field(background)]));
      }
      if (!controller.signal.aborted) canvas = scene;
    }).catch((failure) => {
      if (!controller.signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    });
    return () => controller.abort();
  });

  $effect(() => { void canvas; void error; onLayout?.(); });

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

  async function exportPng() {
    if (!root || !canvas) return;
    exportError = '';
    try {
      await openCanvasPng({ host, context, files: projectFiles, paths: files, surface: root,
        board: { ...canvas, backgrounds }, view: spatial?.imageViewport() });
    } catch (failure) { exportError = failure instanceof Error ? failure.message : String(failure); }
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
      <button class="secondary" onclick={() => open(path)}>{t('Open canvas')}</button>
    {:else}
      {#if canvas}<span class="muted">{canvas.nodes.length} {t('cards')}</span>{/if}
      {#if copy}<button class="secondary" onclick={() => copy?.(host.canvasEmbedLink(path))}>{t('Copy embed link')}</button>{/if}
      <button class="secondary" onclick={() => revision++}>{t('Reload canvas')}</button>
      <button class="secondary" onclick={saveCopy}>{t('Save a copy')}</button>
      {#if host.saveCanvasPng || projectFiles}
        <button class="secondary" disabled={!canvas?.nodes.length} onclick={exportPng}>{t('Export PNG')}</button>
      {/if}
      {#if onedit}<button class="secondary" onclick={onedit}>{t('Edit canvas')}</button>{/if}
    {/if}
  </header>
  {#if exportError || editError}<p role="alert">{exportError || editError}</p>{/if}
  {#if error}
    <p role="alert">{t('Could not preview canvas.')} {error}</p>
  {:else if !canvas}
    <p class="muted" role="status">{t('Loading canvas…')}</p>
  {:else}
    {#if canvas.skipped}<p class="muted" role="status">{canvas.skipped} {t('skipped (invalid or unsupported).')}</p>{/if}
    {#if canvas.nodes.length}
      <SpatialView bind:this={spatial} label={`${host.fileName(path)} preview`} nodes={canvas.nodes} edges={canvas.edges} wheelZoom={!embedded}>
        {#snippet card(id)}
          {@const node = cards.get(id)}
          {#if node}
            <div class="canvas-card" class:group={node.type === 'group'} style:--card-color={node.color ?? 'var(--line)'}>
              {#if node.type === 'group'}
                {@const background = backgrounds.get(id)}
                {#if background && files.has(background) && host.safeRelative(background) && host.imageType(background)}
                  <CanvasFileContent {host} {context} path={background} background />
                {/if}
                <strong>{node.text || 'Group'}</strong>
              {:else if node.type === 'text'}
                {@const html = formatCard(node.text)}
                <div class="canvas-markdown" data-spatial-scroll>{#if html === undefined}{node.text}{:else}{@html html}{/if}</div>
              {:else if node.type === 'file'}
                {@const found = host.safeRelative(node.text) && files.has(node.text)}
                 <div class="canvas-markdown file-body" data-spatial-scroll>
                   <strong>{host.isMarkdown(node.text) ? host.noteTitle(node.text) : host.fileName(node.text)}{node.subpath ?? ''}</strong>
                   {#if found}
                     <button class="secondary" title={node.text} onclick={() => open(node.text, node.subpath)}>{t('Open file')}</button>
                     {#key JSON.stringify([node.text, node.subpath])}
                       <CanvasFileContent {host} {context} path={node.text} subpath={node.subpath} />
                     {/key}
                   {:else}<small>{t('File not found in this project')}</small>{/if}
                 </div>
              {:else}
                <small>{t('Web link')}</small>
                <strong>{node.text}</strong>
                {#if webLink(node.text)}<button class="secondary" onclick={() => navigate({ target: node.text, wiki: false })}>{t('Open link')}</button>{/if}
              {/if}
            </div>
          {/if}
        {/snippet}
      </SpatialView>
    {:else}<p class="muted">{t('No cards to show.')}</p>{/if}
  {/if}
</div>

<style>
  :global(.visual-canvas-host) { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  .preview { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 12px; }
  .embedded { height: clamp(255px, 39vh, 385px); overflow: hidden; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; }
  .embedded h2 { padding: 0; border: 0; }
  .embedded header button { min-height: 28px; }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
  header h2 { font-size: 1.05rem; overflow-wrap: anywhere; }
  header h2, p { margin: 0; }
  header button:first-of-type { margin-left: auto; }
  .canvas-card { position: relative; z-index: 2; width: 100%; height: 100%; overflow: hidden; display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
    border: 2px solid var(--card-color); border-radius: 9px; background: var(--surface); padding: 10px; overflow-wrap: anywhere; }
  .canvas-card.group { z-index: 0; background: color-mix(in srgb, var(--card-color) 14%, transparent); }
  .group strong { position: relative; background: var(--surface); border-radius: 4px; padding-inline: 4px; }
  .canvas-card strong { max-width: 100%; }
  .canvas-card small { color: var(--muted); }
  .file-body > button, .file-body > small { display: block; margin-block: 4px; }
  .canvas-markdown { width: 100%; min-height: 0; overflow: auto; overscroll-behavior: contain; cursor: text; user-select: text; }
  .canvas-markdown :global(:first-child) { margin-top: 0; }
</style>
