<script lang="ts">
  import { t } from './translate.js';
  import { untrack } from 'svelte';
  import { loadSettings, reviewOrders, reviewPresets, saveSettings } from './settings';

  let { project }: { project: string } = $props();
  let preferences = $state(untrack(() => loadSettings(project)));
  let feedback = $state('');
  let error = $state('');

  function save(event: SubmitEvent) {
    event.preventDefault();
    feedback = error = '';
    try { saveSettings(project, preferences); feedback = t('Settings saved.'); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<form class="review-settings" onsubmit={save}>
  <label>{t('Daily new-card limit')} <input type="number" bind:value={preferences.newLimit} min="0" max="10000" step="1" required /></label>
  <label>{t('Daily review limit')} <input type="number" bind:value={preferences.reviewLimit} min="0" max="10000" step="1" required /></label>
  <label>{t('Daily time budget (minutes)')} <input type="number" bind:value={preferences.dailyMinutes} min="0" max="1440" step="1" required /></label>
  <small>{t('Use 0 for unlimited.')}</small>
  <label>{t('Scheduling preset')}
    <select bind:value={preferences.preset}>
      {#each Object.entries(reviewPresets) as [id, label] (id)}<option value={id}>{label}</option>{/each}
    </select>
  </label>
  <label>{t('Review order')}
    <select bind:value={preferences.order}>
      {#each Object.entries(reviewOrders) as [id, label] (id)}<option value={id}>{label}</option>{/each}
    </select>
  </label>
  <label class="toggle"><input type="checkbox" bind:checked={preferences.showIntervals} /> {t('Show next-review intervals on rating buttons')}</label>
  <button type="submit" class="primary">{t('Save settings')}</button>
  {#if feedback}<p role="status">{feedback}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
</form>

<style>
  .review-settings, label { display: grid; gap: 7px; }
  .toggle { display: flex; align-items: center; }
  button { justify-self: start; }
  p { margin: 0; }
</style>
