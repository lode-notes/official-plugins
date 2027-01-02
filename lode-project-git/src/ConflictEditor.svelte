<script lang="ts">
  import { t } from './translate.js';
  import { untrack } from 'svelte';
  import type { Conflict, Resolution } from './git';

  let { conflict, writable, busy, onresolve, oncancel }: {
    conflict: Conflict; writable: boolean; busy: boolean;
    onresolve: (resolution: Resolution) => void; oncancel: () => void;
  } = $props();

  const normalized = (text: string) => text.replace(/\r\n?/gu, '\n');
  let source = $state(untrack(() => conflict.working ?? conflict.ours ?? conflict.theirs ?? ''));
  let result = $state(untrack(() => normalized(source)));
  let deletion = $state(false);
  const blocked = $derived(!writable || busy);
  const hasMarkers = $derived(result.split('\n').some((line) => {
    const marker = /^([<>|])\1*(?= |$)/u.exec(line);
    return marker?.[0].length === conflict.markerSize;
  }));

  function useVersion(text: string | null) {
    deletion = text === null;
    if (text !== null) {
      source = text;
      result = normalized(text);
    }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (blocked || (!deletion && hasMarkers)) return;
    if (deletion) {
      onresolve({ kind: 'delete' });
      return;
    }
    const newline = (conflict.working ?? source).match(/\r\n|\r|\n/u)?.[0] ?? '\n';
    const markdown = result === normalized(source) ? source : result.replaceAll('\n', newline);
    onresolve({ kind: 'text', markdown });
  }
</script>

<form class="merge-editor" onsubmit={save} aria-label={t('Resolve Markdown conflict')}>
  <h3>{conflict.path}</h3>
  <div class="merge-panes">
    {#each [{ id: 'ours', label: t('Ours'), useLabel: t('Use ours'), text: conflict.ours }, { id: 'theirs', label: t('Theirs'), useLabel: t('Use theirs'), text: conflict.theirs }] as side (side.id)}
      <div class="version">
        {#if side.text === null}
          <strong>{side.label}</strong>
          <p class="muted">{t('Deleted on this side.')}</p>
        {:else}
          <label><strong>{side.label}</strong><textarea readonly spellcheck="false" value={side.text}></textarea></label>
        {/if}
        {#if writable}
          <button type="button" class="secondary" disabled={busy} onclick={() => useVersion(side.text)}>
            {side.text === null ? t('Use deletion') : side.useLabel}
          </button>
        {/if}
      </div>
    {/each}
    <div class="version">
      {#if deletion}
        <strong>{t('Result')}</strong>
        <p>{t('The resolution will delete this note.')}</p>
        <button type="button" class="secondary" disabled={blocked} onclick={() => deletion = false}>{t('Edit result')}</button>
      {:else}
        <label><strong>{t('Result')}</strong><textarea readonly={blocked} spellcheck="false" bind:value={result}></textarea></label>
        {#if hasMarkers && writable}<p class="muted">{t('Remove the remaining conflict markers before saving.')}</p>{/if}
      {/if}
    </div>
  </div>
  {#if conflict.base !== null}
    <details>
      <summary>{t('Common ancestor')}</summary>
      <textarea aria-label={t('Common ancestor')} readonly spellcheck="false" value={conflict.base}></textarea>
    </details>
  {/if}
  <div class="merge-actions">
    <button type="button" class="secondary" disabled={busy} onclick={oncancel}>{t('Cancel')}</button>
    {#if writable}
      <button type="submit" class="primary" disabled={busy || (!deletion && hasMarkers)}>
        {deletion ? t('Stage deletion') : t('Save and stage resolution')}
      </button>
    {/if}
  </div>
</form>

<style>
  .merge-editor, .version, label { display: grid; gap: 8px; min-width: 0; }
  h3, p { margin: 0; overflow-wrap: anywhere; }
  .merge-panes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .version { align-content: start; }
  .version button { justify-self: start; }
  textarea { box-sizing: border-box; width: 100%; min-height: 100px; height: min(40vh, 400px); padding: 8px; resize: vertical;
    border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--text); font-family: monospace; }
  details textarea { height: 140px; margin-top: 8px; }
  .merge-actions { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
  @media (max-width: 620px) {
    .merge-panes { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .version:last-child { grid-column: 1 / -1; }
    textarea { height: 150px; }
  }
</style>
