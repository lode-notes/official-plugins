<script lang="ts">
  import { untrack } from 'svelte';
  import { fileName } from '../../shared/project-workflows';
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
  <p>Put KOReader JSON exports in a project folder. While the project is open, highlights sync to <strong>{session.destination}</strong>.</p>
  {#if !onopen}
    <form onsubmit={savePreferences} oninput={() => { saved = false; }}>
      <label>Destination folder <input bind:value={destination} required maxlength="240" /></label>
      <label>Scan interval
        <select bind:value={scanInterval}>
          {#each scanIntervals as seconds (seconds)}<option value={seconds}>{seconds} seconds</option>{/each}
        </select>
      </label>
      <label>Export filename starts with
        <input bind:value={filenamePrefix} maxlength="145" placeholder="Any filename" />
      </label>
      <small>Leave blank to scan all JSON files. Filename matching ignores case.</small>
      <button class="secondary" type="submit" disabled={!destination.trim()}>Save settings</button>
      {#if saved}<p role="status">Settings saved.</p>{/if}
    </form>
  {/if}
  <form onsubmit={watch}>
    <label>Export folder <input bind:value={folder} placeholder="Project-relative path" required disabled={configuring} /></label>
    <div class="actions">
      <button class="primary" type="submit" disabled={configuring || !folder.trim()}>{session.folder ? 'Update folder' : 'Watch folder'}</button>
      {#if session.folder}
        <button class="secondary" type="button" disabled={configuring || session.scanning || session.paused} onclick={() => session.scan(true)}>Sync now</button>
        <button class="secondary" type="button" disabled={configuring} onclick={togglePause}>{session.paused ? 'Resume watching' : 'Pause watching'}</button>
        <button class="secondary" type="button" disabled={configuring} onclick={stop}>Stop watching</button>
      {/if}
    </div>
  </form>
  {#if error || session.error}<p class="modal-error" role="alert">{error || session.error}</p>{/if}
  {#if session.folder}
    <p class="muted" role="status">
      Watching <strong>{session.folder}</strong>.
      {#if session.paused}Paused.
      {:else if session.scanning}Checking exports…
      {:else if session.settling}Waiting for {session.settling} new or changed {session.settling === 1 ? 'export' : 'exports'} to settle.
      {:else if session.exports === 0}{session.filenamePrefix ? 'No matching JSON exports found.' : 'No JSON exports found.'}
      {:else if session.issues.length}Could not sync {session.issues.length} of {session.exports} exports.
      {:else}{session.exports} {session.exports === 1 ? 'export' : 'exports'} up to date.
      {/if}
    </p>
    {#if session.lastSync}
      {@const { booksUpdated, highlightsAdded, filesFailed } = session.lastSync}
      <p class="muted" role="status">
        <strong>Last sync</strong><br />
        {booksUpdated} {booksUpdated === 1 ? 'book' : 'books'} updated,
        {highlightsAdded} {highlightsAdded === 1 ? 'highlight' : 'highlights'} added,
        {filesFailed} {filesFailed === 1 ? 'file' : 'files'} failed.
      </p>
    {/if}
    {#if session.issues.length}
      <ul aria-label="Export errors" class="issues">
        {#each session.issues.slice(0, 12) as issue (issue.path)}
          <li><strong>{fileName(issue.path)}</strong>: {issue.error}</li>
        {/each}
      </ul>
    {/if}
  {/if}
  {#if onopen && session.recent.length}
    <ul aria-label="Recently updated notes">
      {#each session.recent as note (note.path)}
        <li><button class="secondary" type="button" onclick={() => onopen?.(note.path)}>{note.title}</button>
          <span class="muted">{note.added} {note.added === 1 ? 'highlight' : 'highlights'} added</span></li>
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
