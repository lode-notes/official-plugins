<script lang="ts">
  import { t } from './translate';
  import { untrack } from 'svelte';
  import { defaultTasks } from './settings';
  import { taskPriorities } from './metadata';
  import type { TaskPriority } from './metadata';
  import { repeatPresets } from './recurrence';
  import type { PlannedTask, TaskDetails } from './tasks';

  let { notes, task, initialNote, initialDay, inbox = defaultTasks.inbox, busy, onsubmit, oncancel }: {
    notes: readonly { path: string }[]; task?: PlannedTask; initialNote?: string; initialDay?: string; busy: boolean;
    inbox?: string;
    onsubmit: (details: TaskDetails, path?: string) => void; oncancel: () => void;
  } = $props();
  const choices = $props.id();
  let title = $state(untrack(() => task?.title ?? ''));
  let priority = $state<TaskPriority>(untrack(() => task?.priority ?? 'normal'));
  let due = $state(untrack(() => task?.due ?? ''));
  let assignee = $state(untrack(() => task?.assignee ?? ''));
  let scheduled = $state(untrack(() => task ? task.scheduled ?? '' : initialDay ?? ''));
  let start = $state(untrack(() => task?.start ?? ''));
  let repeat = $state(untrack(() => task?.repeat ?? ''));
  let id = $state(untrack(() => task?.parts.fields.id ?? ''));
  let dependencies = $state(untrack(() => task?.parts.fields.dependencies ?? ''));
  let path = $state(untrack(() => {
    if (inbox !== defaultTasks.inbox || initialNote?.toLowerCase() === inbox.toLowerCase()) return '';
    return initialNote ?? '';
  }));
</script>

<form class="task-form" onsubmit={(event) => { event.preventDefault(); onsubmit({ title, priority, assignee, due, scheduled, start, repeat, id, dependencies }, path || undefined); }}>
  <h3>{task ? t('Edit task') : t('Add task')}</h3>
  <label>{t('Task title')} <input required maxlength="2000" bind:value={title} /></label>
  {#if !task}
    <label>{t('Save in')}
      <select bind:value={path}>
        <option value="">{inbox}</option>
        {#each notes as { path: note } (note)}
          {#if note.toLowerCase() !== inbox.toLowerCase()}<option value={note}>{note}</option>{/if}
        {/each}
      </select>
    </label>
  {/if}
  <div class="fields">
    <label>{t('Due date')} <input type="date" min="0001-01-01" max="9999-12-31" bind:value={due} /></label>
    <label>{t('Scheduled date')} <input type="date" min="0001-01-01" max="9999-12-31" bind:value={scheduled} /></label>
    <label>{t('Start date')} <input type="date" min="0001-01-01" max="9999-12-31" bind:value={start} /></label>
    <label>{t('Priority')} <select bind:value={priority}>
      {#each taskPriorities as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
    </select></label>
    <label>{t('Assignee')} <input bind:value={assignee} /></label>
  </div>
  <label>{t('Repeat')} <input placeholder={t('No recurrence')} list={choices} maxlength="120" bind:value={repeat} /></label>
  <datalist id={choices}>{#each repeatPresets as rule (rule)}<option value={rule}></option>{/each}</datalist>
  <details class="muted">
    <summary>{t('Repeat rule examples')}</summary>
    <p>{t('Try')} <code>every week on Monday and Thursday</code>{t('. Add')} <code>when done</code> {t('to repeat from completion. See')} <a href="https://docs.lodenotes.com/workflows/tasks/#store-dates-and-recurrence-in-markdown" target="_blank" rel="noreferrer">{t('how recurrence is stored in Markdown')}</a>.</p>
  </details>
  <details open={Boolean(task?.parts.fields.id || task?.parts.fields.dependencies)}>
    <summary>{t('Task dependencies')}</summary>
    <div class="fields">
      <label>{t('Task ID')} <input placeholder={t('review-draft')} maxlength="80" bind:value={id} /></label>
      <label>{t('Prerequisite task IDs')} <input placeholder={t('draft, fact-check')} maxlength="500" bind:value={dependencies} /></label>
    </div>
  </details>
  <div class="task-actions">
    <button class="primary" type="submit" disabled={busy || !title.trim()}>{task ? t('Save task') : t('Add task')}</button>
    <button class="secondary" type="button" disabled={busy} onclick={oncancel}>{t('Cancel')}</button>
  </div>
</form>

<style>
  .task-form { display: grid; gap: 7px; border: 1px solid var(--line); padding: 10px; border-radius: var(--lode-control-radius); }
  h3, p { margin: 0; }
  label { display: grid; gap: 3px; font-size: .86em; min-width: 0; }
  input, select { min-width: 0; }
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr)); gap: 8px; }
  .task-actions { display: flex; gap: 5px; }
  details { font-size: .8em; }
</style>
