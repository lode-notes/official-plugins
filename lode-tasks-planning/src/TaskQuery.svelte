<script lang="ts">
  import { t } from './translate';
  import { noteTitle, shiftDay, templateDate } from './markdown';
  import type { PlanningState } from './state.svelte';
  import { parseTaskQuery } from './query';
  import { changeTaskStatus, type PlannedTask } from './tasks';
  import { taskKey } from './timeline';

  let { planning, origin, source }: {
    planning: PlanningState; origin: string; source: string;
  } = $props();
  const pageSize = 40;
  let shown = $state(pageSize);
  let now = $state.raw(new Date());
  let pending = $state(false);
  let error = $state('');
  const today = $derived(templateDate(now));
  const query = $derived.by(() => {
    try { return { run: parseTaskQuery(source, origin, today), error: '' }; }
    catch (failure) { return { error: message(failure) }; }
  });
  const blocked = $derived(planning.blocked);
  const groups = $derived(query.run?.(planning.tasks, blocked) ?? []);
  const count = $derived(groups.reduce((total, group) => total + group.tasks.length, 0));
  const visible = $derived.by(() => {
    let remaining = shown;
    return groups.flatMap(({ label, tasks }) => {
      if (remaining <= 0 || tasks.length === 0) return [];
      const page = tasks.slice(0, remaining);
      remaining -= page.length;
      return [{ label, tasks: page }];
    });
  });

  $effect(() => {
    const midnight = shiftDay(now, 1);
    midnight.setHours(0, 0, 0, 0);
    const timer = setTimeout(() => { now = new Date(); }, Math.max(1, midnight.getTime() - Date.now()));
    return () => clearTimeout(timer);
  });

  function message(value: unknown) {
    return value instanceof Error ? value.message : String(value);
  }

  async function act(action: () => Promise<void>) {
    if (pending) return;
    pending = true;
    error = '';
    try { await action(); }
    catch (failure) { error = message(failure); }
    finally { pending = false; }
  }

  function toggle(task: PlannedTask, input: HTMLInputElement) {
    const checked = input.checked;
    input.checked = task.checked;
    void act(() => planning.saveEdits(task, changeTaskStatus(task, checked ? 'done' : 'todo')));
  }
</script>

<section class="task-query" aria-label={t('Task query')}>
  {#if query.error}
    <p class="modal-error" role="alert">{query.error}</p>
  {:else}
    <p class="muted count" role="status">
      {planning.snapshot.indexing ? t('Indexing notes…') : count === 1 ? t('1 task') : count ? t('{count} tasks', { count }) : t('No matching tasks.')}
    </p>
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
    {#each visible as group}
      {#if group.label}<p class="group-label">{group.label}</p>{/if}
      <ul aria-label={group.label || t('Matching tasks')}>
        {#each group.tasks as task (taskKey(task))}
          {@const title = task.title || t('Untitled task')}
          <li class:completed={task.checked}>
            <input type="checkbox" aria-label={task.checked ? t('Reopen {title}', { title }) : t('Complete {title}', { title })} checked={task.checked}
              disabled={pending} onchange={(event) => toggle(task, event.currentTarget)} />
            <div class="task-text">
              <span class="task-title">{title}</span>
              <div class="task-details muted">
                <button type="button" title={task.path} aria-label={t('Open note for {title}', { title })} disabled={pending}
                  onclick={() => act(() => planning.openTask(task))}>{noteTitle(task.path)}</button>
                {#if task.due}<span class:overdue={!task.checked && task.due < today}>{t('Due')} <time datetime={task.due}>{task.due}</time></span>{/if}
                {#if task.scheduled}<span>{t('Scheduled')} <time datetime={task.scheduled}>{task.scheduled}</time></span>{/if}
                {#if task.start}<span>{t('Starts')} <time datetime={task.start}>{task.start}</time></span>{/if}
                {#if blocked.has(task)}<span class="blocked">{t('Blocked ·')} {blocked.get(task)}</span>{/if}
              </div>
            </div>
          </li>
        {/each}
      </ul>
    {/each}
    {#if count > shown}<button type="button" class="secondary more" onclick={() => shown += pageSize}>{t('Show more tasks')}</button>{/if}
  {/if}
</section>

<style>
  .task-query { margin: .75em 0; padding: .65em .85em; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
  .task-query :is(ul, p) { margin: 0; }
  .task-query ul { display: grid; list-style: none; padding: 0; }
  .task-query li { display: flex; align-items: start; gap: .55em; padding: .4em 0; }
  .task-query li + li { border-top: 1px solid var(--line); }
  input[type='checkbox'] { margin-top: .36em; flex: none; }
  .count, .task-details { font-size: .82em; }
  .task-query .group-label { margin-top: .55em; font-weight: 650; }
  .task-text { min-width: 0; overflow-wrap: anywhere; }
  .task-details { display: flex; flex-wrap: wrap; gap: .1em .8em; align-items: baseline; }
  .task-details button { padding: 0; color: var(--accent); text-align: start; }
  .task-details button:hover { text-decoration: underline; }
  .completed .task-title { color: var(--muted); text-decoration: line-through; }
  .overdue, .blocked { color: var(--warning); }
  .more { margin-top: .35em; }
</style>
