<script lang="ts">
  import { t } from './translate';
  import type { Snippet } from 'svelte';
  import { noteTitle } from './markdown';
  import { taskPriorities } from './metadata';
  import type { TaskStatus } from './metadata';
  import type { CardDetails, PlannedTask } from './tasks';
  import { taskKey } from './timeline';

  let { taskStatuses, task, today, busy, blocked, eventLabel, boardActions, dropEdge, draggable = false,
    onstatus, onedit, onopen, ondragstart, ondragend, onsavedetails }: {
    taskStatuses: { id: TaskStatus; label: string }[];
    task: PlannedTask; today: string; busy: boolean; blocked?: string; eventLabel?: Snippet; draggable?: boolean;
    boardActions?: Snippet; dropEdge?: 'before' | 'after';
    onstatus: (task: PlannedTask, status: TaskStatus) => void;
    onedit: (task: PlannedTask) => void; onopen: (task: PlannedTask) => void;
    ondragstart?: (event: DragEvent, task: PlannedTask) => void; ondragend?: () => void;
    onsavedetails?: (task: PlannedTask, details: CardDetails) => Promise<boolean>;
  } = $props();
  const priority = $derived(taskPriorities.find(({ id }) => id === task.priority));
  const title = $derived(task.title || t('Untitled task'));
  let editing = $state.raw<PlannedTask>();
  let details = $state<CardDetails>({ priority: 'normal' });

  function toggleDetails() {
    if (editing) {
      editing = undefined;
      return;
    }
    editing = task;
    details = { priority: task.priority, due: task.due ?? '', assignee: task.assignee ?? '' };
  }

  async function saveDetails(event: SubmitEvent) {
    event.preventDefault();
    if (editing && await onsavedetails?.(editing, details)) editing = undefined;
  }
</script>

<li class="task-card" class:completed={task.checked} draggable={draggable && !editing}
  data-task-key={taskKey(task)} class:drop-before={dropEdge === 'before'} class:drop-after={dropEdge === 'after'}
  ondragstart={(event) => ondragstart?.(event, task)} ondragend={() => ondragend?.()}>
  <div class="task-main">
    <input type="checkbox" aria-label={task.checked ? t('Reopen {title}', { title }) : t('Complete {title}', { title })} checked={task.checked}
      disabled={busy} onchange={(event) => { event.currentTarget.checked = task.checked; onstatus(task, task.checked ? 'todo' : 'done'); }} />
    <button type="button" class="task-title" title={title} aria-label={t('Edit {title}', { title })} disabled={busy} onclick={() => onedit(task)}>{title}</button>
  </div>
  <div class="task-detail">
    <button class="task-link" type="button" title={task.path} aria-label={t('Open note for {title}', { title })} disabled={busy} onclick={() => onopen(task)}>{noteTitle(task.path)}</button>
    {@render eventLabel?.()}
    {#if task.due}<span class:overdue={!task.checked && task.due < today}>{t('Due')} <time datetime={task.due}>{task.due}</time></span>{/if}
    {#if task.scheduled}<span>{t('Scheduled')} <time datetime={task.scheduled}>{task.scheduled}</time></span>{/if}
    {#if task.start}<span>{t('Starts')} <time datetime={task.start}>{task.start}</time></span>{/if}
    {#if task.completed && task.checked}<span>{t('Done')} <time datetime={task.completed}>{task.completed}</time></span>{/if}
    {#if priority?.symbol}<span class="priority" data-priority={priority.id}>{priority.label} {t('priority')}</span>{/if}
    {#if task.assignee}<span>{t('Assigned to')} {task.assignee}</span>{/if}
    {#if task.repeat}<span title={task.repeat}>↻ {task.repeat}</span>{/if}
    {#if blocked}<span class="blocked">{t('Blocked ·')} {blocked}</span>{/if}
  </div>
  <select aria-label={t('Status for {title}', { title })} value={task.status} disabled={busy}
    onchange={(event) => { const next = event.currentTarget.value as TaskStatus; event.currentTarget.value = task.status; onstatus(task, next); }}>
    {#each taskStatuses as status (status.id)}<option value={status.id}>{status.label}</option>{/each}
  </select>
  {#if onsavedetails}
    <div class="card-actions">
      <button type="button" class="secondary" aria-expanded={Boolean(editing)} aria-label={t('Edit card details for {title}', { title })}
        disabled={busy} onclick={toggleDetails}>{t('Card details')}</button>
      {@render boardActions?.()}
    </div>
    {#if editing}
      <form class="card-fields" onsubmit={saveDetails}>
        <fieldset disabled={busy}>
          <label>{t('Priority')} <select aria-label={t('Priority')} bind:value={details.priority}>
            {#each taskPriorities as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
          </select></label>
          <label>{t('Due date')} <input type="date" min="0001-01-01" max="9999-12-31" bind:value={details.due} /></label>
          <label>{t('Assignee')} <input bind:value={details.assignee} /></label>
          <button type="submit" class="primary">{t('Save details')}</button>
        </fieldset>
      </form>
    {/if}
  {/if}
</li>

<style>
  .task-card { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 3px 8px; padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--surface); }
  .task-card[draggable='true'] { cursor: grab; }
  .task-main { display: flex; align-items: start; min-width: 0; gap: 5px; }
  .task-main input { margin-top: 3px; }
  .task-title { padding: 0; text-align: start; color: var(--text); font-weight: 650; overflow-wrap: anywhere; }
  .task-title:hover, .task-link:hover { text-decoration: underline; }
  .completed .task-title { color: var(--muted); }
  .task-detail { display: flex; min-width: 0; flex-wrap: wrap; gap: 3px 9px; color: var(--muted); font-size: .78em; grid-column: 1 / -1; }
  .task-detail span { overflow-wrap: anywhere; }
  .task-link { color: var(--accent); padding: 0; overflow-wrap: anywhere; text-align: start; }
  .task-card > select { grid-column: 2; grid-row: 1; font-size: .76em; padding: 2px 4px; }
  .card-actions, .card-fields { grid-column: 1 / -1; }
  .card-actions { display: flex; flex-wrap: wrap; gap: 4px; }
  .card-fields fieldset { display: grid; min-width: 0; gap: 4px; margin: 0; padding: 4px 0; border: 0; }
  .card-fields label { display: grid; gap: 2px; font-size: .85em; }
  .card-fields input { min-width: 0; }
  .drop-before { box-shadow: 0 -3px var(--accent); }
  .drop-after { box-shadow: 0 3px var(--accent); }
  .overdue, .blocked, .priority[data-priority='highest'], .priority[data-priority='high'] { color: var(--warning); }
</style>
