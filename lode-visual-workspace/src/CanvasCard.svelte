<script lang="ts">
  import { t } from '../../shared/translate.js';
  import { getContext } from 'svelte';
  import { Handle, NodeResizer, Position, type NodeProps, type ResizeParams } from '@xyflow/svelte';
  import { canvasColor, field, sides, webUrl } from './canvas-document';
  import { cardTitle, type FlowCard } from './canvas-flow';
  import CanvasFileContent from './CanvasFileContent.svelte';
  import type { CanvasMountContext, VisualWorkspaceHost } from './host';

  let { data, selected }: NodeProps<FlowCard> = $props();
  const editor = getContext<{
    host: VisualWorkspaceHost; context: CanvasMountContext; resize(id: string, geometry: ResizeParams): void;
    hasFile(path: string): boolean;
    editNote(id: string, editing: boolean): void;
  }>('lode-canvas-editor');
  const positions = { top: Position.Top, right: Position.Right, bottom: Position.Bottom, left: Position.Left };
  const labels = { text: 'Text', file: 'Project file', link: 'Web link', group: 'Group' };
  const card = $derived(data.card);
  const text = $derived(field(card.text));
  const html = $derived(card.type === 'text' && text ? markdown(text) : undefined);
  const file = $derived(field(card.file));
  const url = $derived(field(card.url));
  const background = $derived(field(card.background));

  function markdown(source: string) {
    try { return editor.host.renderMarkdown(source); }
    catch { return undefined; }
  }

  function follow(event: MouseEvent) {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const { target, kind } = (link as HTMLElement).dataset;
    if (event.type === 'click' && target && (kind === 'wiki' || kind === 'link')) {
      editor.context.navigate({ target, wiki: kind === 'wiki', from: editor.context.path });
    }
  }
</script>

<NodeResizer isVisible={selected} minWidth={80} minHeight={45}
  onResizeEnd={(_, geometry) => editor.resize(card.id, geometry)} />
{#each sides as side (side)}
  <Handle type="source" id={side} position={positions[side]} aria-label={t('Connect {side}', { side })} />
{/each}
<article class:group={card.type === 'group'} class:selected style:--card-color={canvasColor(card.color) ?? 'var(--line)'}>
  <header class="lode-canvas-card-header">
    {card.type === 'group' ? cardTitle(card) : card.type === 'file' && file ? editor.host.fileName(file) : labels[card.type]}
  </header>
  {#if card.type === 'text'}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (delegates native anchor activation) -->
    <div class="card-body nodrag nopan nowheel" onclick={follow} onauxclick={follow}>
      {#if html !== undefined}{@html html}{:else}{text || 'Empty text card'}{/if}
    </div>
  {:else if card.type === 'file'}
    <div class="card-body nodrag nopan nowheel">
      {#if file && editor.hasFile(file)}
        <button type="button" class="secondary" onclick={() => editor.context.open(file, field(card.subpath))}>{t('Open file')}</button>
        {#key JSON.stringify([file, card.subpath])}
          <CanvasFileContent host={editor.host} context={editor.context} path={file} subpath={field(card.subpath)}
            onediting={(editing) => editor.editNote(card.id, editing)} />
        {/key}
      {:else if file}<small>{t('File not found in this project')}</small>
      {:else}<strong>{t('Choose a project file')}</strong>{/if}
    </div>
  {:else if card.type === 'group'}
    {#if background && editor.hasFile(background) && editor.host.safeRelative(background) && editor.host.imageType(background)}
      <CanvasFileContent host={editor.host} context={editor.context} path={background} background />
    {/if}
  {:else if card.type === 'link'}
    <div class="card-body nodrag nopan nowheel">
      <strong>{url || 'Add a web address'}</strong>
      {#if webUrl(url)}
        <button type="button" class="secondary" onclick={() => editor.context.navigate({ target: url, wiki: false })}>{t('Open link')}</button>
      {/if}
    </div>
  {/if}
</article>

<style>
  article { display: flex; flex-direction: column; width: 100%; height: 100%; color: var(--text); background: var(--surface);
    border: 1px solid var(--card-color); border-radius: 8px; overflow: hidden; }
  article.group { position: relative; background: color-mix(in srgb, var(--card-color) 13%, transparent); pointer-events: none; }
  article.selected { outline: 2px solid var(--accent); outline-offset: 2px; }
  header { padding: 5px 9px; font-size: .83rem; font-weight: 600; color: var(--muted); cursor: grab;
    background: color-mix(in srgb, var(--card-color) 17%, var(--surface)); border-bottom: 1px solid var(--card-color);
    overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .group header { position: relative; z-index: 1; align-self: flex-start; pointer-events: auto; max-width: 100%; }
  .card-body { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 8px 9px; overflow-wrap: anywhere; }
  .card-body :global(:first-child) { margin-top: 0; }
  .card-body > button, .card-body > small { display: block; margin-bottom: 6px; }
  :global(.lode-canvas-group-node) { pointer-events: none !important; }
</style>
