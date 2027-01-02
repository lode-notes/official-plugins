<script lang="ts">
  import { t } from '../translate.js';
  import { untrack } from 'svelte';
  import { fileName } from '../../../shared/project-workflows';
  import { scanIntervals, type ReadingHighlightSession } from './session.svelte';

  let { session, onopen }: { session: ReadingHighlightSession; onopen?: (path: string) => void } = $props();
  let folder = $state(untrack(() => session.folder || session.suggestedFolder));
  let destination = $state(untrack(() => session.destination));
  let scanInterval = $state(untrack(() => session.scanInterval));
  let filenamePrefix = $state(untrack(() => session.filenamePrefix));
  let saved = $state(false);
  let error = $state('');
  let configuring = $state(false);

  async function watch(event: SubmitEvent) {
    event.preventDefault();
    configuring = true;
    error = '';
    try { await session.watch(folder); folder = session.folder; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { configuring = false; }
  }

  function stop() {
    error = '';
    try { session.unwatch(); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function savePreferences(event: SubmitEvent) {
    event.preventDefault();
    saved = false;
    error = '';
    try {
      session.setPreferences(destination, session.paused, scanInterval, filenamePrefix);
      destination = session.destination;
      filenamePrefix = session.filenamePrefix;
      saved = true;
    }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function togglePause() {
    error = '';
    try { session.setPreferences(session.destination, !session.paused); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<div class="modal-form">
  <p>{t('Put KOReader JSON exports in a project folder. While the project is open, highlights sync to')} <strong>{session.destination}</strong>.</p>
  {#if !onopen}
    <form onsubmit={savePreferences} oninput={() => { saved = false; }}>
      <label>{t('Highlight destination folder')} <input bind:value={destination} required maxlength="240" /></label>
      <label>{t('Scan interval')}
        <select bind:value={scanInterval}>
          {#each scanIntervals as seconds (seconds)}<option value={seconds}>{seconds} {t('seconds')}</option>{/each}
        </select>
      </label>
      <label>{t('Export filename starts with')}
        <input bind:value={filenamePrefix} maxlength="145" placeholder={t('Any filename')} />
      </label>
      <small>{t('Leave blank to scan all JSON files. Filename matching ignores case.')}</small>
      <button class="secondary" type="submit" disabled={!destination.trim()}>{t('Save settings')}</button>
      {#if saved}<p role="status">{t('Settings saved.')}</p>{/if}
    </form>
  {/if}
  <form onsubmit={watch}>
    <label>{t('Export folder')} <input bind:value={folder} placeholder={t('Project-relative path')} required disabled={configuring} /></label>
    <div class="actions">
      <button class="primary" type="submit" disabled={configuring || !folder.trim()}>{session.folder ? t('Update folder') : t('Watch folder')}</button>
      {#if session.folder}
        <button class="secondary" type="button" disabled={configuring || session.scanning || session.paused} onclick={() => session.scan(true)}>{t('Sync now')}</button>
        <button class="secondary" type="button" disabled={configuring} onclick={togglePause}>{session.paused ? t('Resume watching') : t('Pause watching')}</button>
        <button class="secondary" type="button" disabled={configuring} onclick={stop}>{t('Stop watching')}</button>
      {/if}
    </div>
  </form>
  {#if error || session.error}<p class="modal-error" role="alert">{error || session.error}</p>{/if}
  {#if session.folder}
    <p class="muted" role="status">
      {t('Watching')} <strong>{session.folder}</strong>.
      {#if session.paused}{t('Paused.')}
      {:else if session.scanning}{t('Checking exports…')}
      {:else if session.settling}{session.settling === 1
        ? t('Waiting for one new or changed export to settle.')
        : t('Waiting for {count} new or changed exports to settle.', { count: session.settling })}
      {:else if session.exports === 0}{session.filenamePrefix ? t('No matching JSON exports found.') : t('No JSON exports found.')}
      {:else if session.issues.length}{t('Could not sync {failed} of {total} exports.', { failed: session.issues.length, total: session.exports })}
      {:else}{session.exports === 1 ? t('1 export up to date.') : t('{count} exports up to date.', { count: session.exports })}
      {/if}
    </p>
    {#if session.lastSync}
      {@const { booksUpdated, highlightsAdded, filesFailed } = session.lastSync}
      <p class="muted" role="status">
        <strong>{t('Last sync')}</strong><br />
        {booksUpdated === 1 ? t('1 book updated') : t('{count} books updated', { count: booksUpdated })},
        {highlightsAdded === 1 ? t('1 highlight added') : t('{count} highlights added', { count: highlightsAdded })},
        {filesFailed === 1 ? t('1 file failed') : t('{count} files failed', { count: filesFailed })}.
      </p>
    {/if}
    {#if session.issues.length}
      <ul aria-label={t('Export errors')} class="issues">
        {#each session.issues.slice(0, 12) as issue (issue.path)}
          <li><strong>{fileName(issue.path)}</strong>: {issue.error}</li>
        {/each}
      </ul>
    {/if}
  {/if}
  {#if onopen && session.recent.length}
    <ul aria-label={t('Recently updated notes')}>
      {#each session.recent as note (note.path)}
        <li><button class="secondary" type="button" onclick={() => onopen?.(note.path)}>{note.title}</button>
          <span class="muted">{note.added === 1 ? t('1 highlight added') : t('{count} highlights added', { count: note.added })}</span></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  form, label { display: grid; gap: 6px; }
  .actions, li { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  ul { display: grid; gap: 6px; padding: 0; margin: 0; list-style: none; }
  .issues li { display: block; overflow-wrap: anywhere; }
  button { overflow-wrap: anywhere; min-width: 0; }
</style>
