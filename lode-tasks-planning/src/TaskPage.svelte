<script lang="ts">
  import TaskQuery from './TaskQuery.svelte';
  import type { PlanningState } from './state.svelte';
  import { t } from './translate';

  let { key, planning, view, links }: {
    key: string; planning: PlanningState; links: boolean;
    view?: { getState(): { data: unknown }; setState(data: string): void; setTitle(title: string): void };
  } = $props();

  function load(): { initial: string; saved: string[] } {
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (typeof data?.initial === 'string' && Array.isArray(data.saved) &&
        data.saved.every((item: unknown) => typeof item === 'string')) return data;
    } catch { /* Fall back to the built-in query. */ }
    return { initial: 'overdue', saved: [] };
  }
  let prefs = $state(load());
  function initialQuery() {
    const data = view?.getState().data;
    return typeof data === 'string' ? data : prefs.initial;
  }
  let source = $state(initialQuery());
  let message = $state('');
  const query = $derived(source.trim());
  const url = $derived('lode://plugin/lode-tools.tasks-planning/tasks?' + new URLSearchParams({ q: query }));
  $effect(() => {
    view?.setState(source);
    view?.setTitle(query.replace(/\n/g, ' · ').slice(0, 60) || t('Task page'));
    message = '';
  });

  function save() {
    const next = load();
    if (!view) next.initial = query;
    else if (next.saved.includes(query)) next.saved = next.saved.filter(item => item !== query);
    else next.saved.push(query);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      prefs = next;
      message = t('Saved on this device');
    } catch { message = t('Could not save task pages.'); }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(`[${t('Tasks')}](${url})`);
      message = t('Link copied');
    } catch { message = url; }
  }
</script>

<div class="task-page">
  <label>{view ? t('Task query') : t('Default task query')}
    <textarea rows="4" bind:value={source} spellcheck="false" placeholder={'overdue\npath includes Projects/Atlas/'}></textarea>
  </label>
  <div class="actions">
    <button disabled={!query} onclick={save}>{view && prefs.saved.includes(query) ? t('Remove search') : t('Save')}</button>
    {#if view && links}
      <button disabled={!query || url.length > 8192} onclick={copy}>{t('Copy Markdown link')}</button>
    {/if}
    {#if message}<span role="status">{message}</span>{/if}
  </div>
  {#if view}
    <div class="actions">
      {#each prefs.saved as item}
        <button onclick={() => source = item}>{item.replace(/\n/g, ' · ')}</button>
      {/each}
    </div>
    {#if query}
      {#key query}<TaskQuery {planning} source={query} origin="" />{/key}
    {/if}
  {/if}
</div>

<style>
  .task-page { padding: 1rem; height: 100%; overflow: auto; overflow-wrap: anywhere; }
  textarea { display: block; width: 100%; margin-block: .5rem; font: inherit; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin-bottom: .75rem; }
  button { white-space: normal; max-width: 100%; }
</style>
