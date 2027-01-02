<script lang="ts">
  import { t } from './translate.js';
  import { untrack } from 'svelte';
  import InboxRules from './InboxRules.svelte';
  import { queueFilters, queueOrders } from './model';
  import type { InboxSession } from './session.svelte';

  let { session, configuring = $bindable(false), showRules = false }: {
    session: InboxSession; configuring?: boolean; showRules?: boolean;
  } = $props();
  let folder = $state(untrack(() => session.settings.folder || 'Import Inbox'));
  let rulesOpen = $state(untrack(() => showRules));
  let queueFilter = $state(untrack(() => session.settings.queueFilter));
  let queueOrder = $state(untrack(() => session.settings.queueOrder));
  let queueSaved = $state(false);
  let queueError = $state('');
  let error = $state('');
  const locked = $derived(session.busy || Boolean(session.activePath) || session.batch || configuring);

  async function configure(action: () => unknown) {
    configuring = true;
    error = '';
    try {
      await action();
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { configuring = false; }
  }

  function togglePause() {
    error = '';
    try { session.setPaused(!session.settings.paused); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function saveQueuePreferences(event: SubmitEvent) {
    event.preventDefault();
    queueSaved = false;
    queueError = '';
    try { session.setQueuePreferences({ queueFilter, queueOrder }); queueSaved = true; }
    catch (failure) { queueError = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<form class="inbox-tools" onsubmit={(event) => {
  event.preventDefault();
  void configure(async () => {
    await session.watch(folder);
    folder = session.settings.folder;
  });
}}>
  <label>{t('Watched folder')} <input bind:value={folder} placeholder={t('Project-relative path')} required disabled={locked} /></label>
  <button type="submit" class="primary" disabled={locked || !folder.trim()}>{session.projectFolder ? t('Update folder') : t('Watch folder')}</button>
  {#if session.mounts}
    <button type="button" class="secondary" disabled={locked} onclick={() => configure(() => session.watchExternal())}>
      {session.settings.external ? t('Change external folder…') : t('Watch external folder…')}
    </button>
  {/if}
  {#if session.settings.external}
    <button type="button" class="secondary" disabled={locked} onclick={() => configure(() => session.stopExternal())}>{t('Stop watching external folder')}</button>
  {/if}
  {#if session.watchedFolder}
    <button type="button" class="secondary" disabled={locked} onclick={togglePause}>
      {session.settings.paused ? t('Resume watching') : t('Pause watching')}
    </button>
  {/if}
  {#if !showRules}
    <button type="button" class="secondary" aria-expanded={rulesOpen} onclick={() => rulesOpen = !rulesOpen}>{t('Conversion rules')}</button>
  {/if}
</form>
{#if session.settings.external}
  <p class="muted">{t('External source:')} <strong>{session.settings.external.name}</strong> {t('(read-only). Originals stay outside the project.')}</p>
{/if}
{#if session.error}<p class="modal-error" role="alert">{session.error}</p>{/if}
{#if error}<p class="modal-error" role="alert">{error}</p>{/if}
{#if rulesOpen}<InboxRules {session} />{/if}
{#if showRules}
  <form class="inbox-tools" onsubmit={saveQueuePreferences} onchange={() => { queueSaved = false; }}>
    <label>{t('Default queue filter')}
      <select bind:value={queueFilter}>
        {#each Object.entries(queueFilters) as [id, label] (id)}<option value={id}>{label}</option>{/each}
      </select>
    </label>
    <label>{t('Queue order')}
      <select bind:value={queueOrder}>
        {#each Object.entries(queueOrders) as [id, label] (id)}<option value={id}>{label}</option>{/each}
      </select>
    </label>
    <button type="submit" class="secondary">{t('Save queue preferences')}</button>
  </form>
  {#if queueSaved}<p role="status">{t('Queue preferences saved.')}</p>{/if}
  {#if queueError}<p class="modal-error" role="alert">{queueError}</p>{/if}
{/if}

<style>
  .inbox-tools { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; }
  label { display: grid; gap: 4px; min-width: 0; }
  input { max-width: 100%; }
</style>
