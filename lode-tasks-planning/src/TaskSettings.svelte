<script lang="ts">
  import { untrack } from 'svelte';
  import { validState } from './metadata';
  import { t } from './translate';
  import { agendaRanges, loadSettings, plannerViews, planningDates, saveSettings } from './settings';

  let { project }: { project: string } = $props();
  let settings = $state(untrack(() => loadSettings(project)));
  let states = $state(untrack(() => settings.states.join('\n')));
  let feedback = $state('');
  let error = $state('');
  const weekdays = new Intl.DateTimeFormat(undefined, { weekday: 'long' });

  function save(event: SubmitEvent) {
    event.preventDefault();
    feedback = error = '';
    try {
      const names = states.split('\n').map(name => name.trim()).filter(Boolean);
      if (names.some(name => !validState(name)) || new Set(names.map(name => name.toLowerCase())).size !== names.length) {
        error = t('Use unique custom names of up to 48 characters. Start with a letter or number and use only letters, numbers, spaces, hyphens or underscores.');
        return;
      }
      saveSettings(project, { ...settings, states: names, savedFilters: loadSettings(project).savedFilters });
      feedback = t('Settings saved.');
    }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<form class="task-settings" onsubmit={save}>
  <label>{t('Custom task states, one per line in cycle order between In progress and Done')}
    <textarea rows="4" bind:value={states} placeholder={t('Blocked\nWaiting for review')}></textarea>
  </label>
  <label>{t('Default task inbox note')} <input bind:value={settings.inbox} maxlength="240" required /></label>
  <label>{t('Default planner view')}
    <select bind:value={settings.view}>
      {#each Object.entries(plannerViews) as [id, label] (id)}<option value={id}>{label}</option>{/each}
    </select>
  </label>
  <label>{t('First day of the week')}
    <select bind:value={settings.weekStart}>
      {#each Array.from({ length: 7 }, (_, day) => day) as day (day)}
        <option value={day}>{weekdays.format(new Date(2023, 0, day + 1))}</option>
      {/each}
    </select>
  </label>
  <label class="toggle"><input type="checkbox" bind:checked={settings.showDone} /> {t('Show completed tasks by default')}</label>
  <label>{t('Default calendar and agenda date filter')}
    <select bind:value={settings.dateMode}>
      {#each Object.entries(planningDates) as [id, label] (id)}<option value={id}>{label}</option>{/each}
    </select>
  </label>
  <label>{t('Default agenda range')}
    <select bind:value={settings.agendaLength}>
      {#each agendaRanges as days (days)}<option value={days}>{t('{days} days', { days })}</option>{/each}
    </select>
  </label>
  <button type="submit" class="primary">{t('Save settings')}</button>
  {#if feedback}<p role="status">{feedback}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
</form>

<style>
  .task-settings, label { display: grid; gap: 7px; }
  .toggle { display: flex; align-items: center; }
  button { justify-self: start; }
  p { margin: 0; }
</style>
