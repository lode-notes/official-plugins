<script lang="ts">
  import { t } from './translate';
  import { ContactTimelineIndex, contactTimeline } from './contact-timeline';
  import { noteTitle, shiftDay, templateDate } from './markdown';
  import type { PlanningState } from './state.svelte';
  import type { PlannedTask } from './tasks';

  let { planning, open }: { planning: PlanningState; open: (path: string) => void } = $props();
  const recordInput = $props.id();
  let records = $state.raw<string[]>([]);
  let loading = $state(true);
  export function update(paths: string[] | null, indexing: boolean) {
    if (paths) records = paths;
    loading = indexing;
  }
  const index = new ContactTimelineIndex();
  let selected = $state('');
  let record = $derived(records.includes(selected) ? selected : records[0]);
  let indexed = $derived(index.read(planning.snapshot.notes, planning.snapshot.documents));
  let timeline = $derived(record ? contactTimeline(indexed, record, planning.tasks) : undefined);
  let today = $state(templateDate(new Date()));
  let soon = $state(templateDate(shiftDay(new Date(), 7)));
  let error = $state('');

  $effect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      today = templateDate(now);
      soon = templateDate(shiftDay(now, 7));
    }, 60_000);
    return () => clearInterval(timer);
  });

  function deadline(due: string | undefined) {
    if (!due || due > soon) return '';
    if (due < today) return t('Overdue');
    if (due === today) return t('Due today');
    return t('Due soon');
  }

  let flaggedNotes = $derived(timeline?.attention.filter(({ awaitingReply, due }) => awaitingReply || deadline(due)) ?? []);
  let flaggedTasks = $derived(timeline?.tasks.filter(({ due }) => deadline(due)) ?? []);

  async function openTask(task: PlannedTask) {
    error = '';
    try { await planning.openTask(task); }
    catch { error = t('Could not open the source task.'); }
  }
</script>

<div class="contact-timeline">
  {#if loading || planning.snapshot.indexing}
    <p role="status">{t('Indexing project notes…')}</p>
  {/if}
  {#if planning.snapshot.skipped}
    <p role="status">{t('Some project notes could not be indexed.')}</p>
  {/if}
  {#if record && timeline}
    <div class="record">
      <label for={recordInput}>{t('Record')}</label>
      <select id={recordInput} value={record} onchange={(event) => { selected = event.currentTarget.value; error = ''; }}>
        {#each records as path (path)}
          <option value={path}>{path.replace(/\.md$/i, '')}</option>
        {/each}
      </select>
      <button onclick={() => open(record)}>{t('Open record')}</button>
    </div>

    <h3>{t('Needs attention')}</h3>
    {#if flaggedNotes.length || flaggedTasks.length}
      <ul>
        {#each flaggedNotes as note (note.path)}
          <li>
            <button onclick={() => open(note.path)}>{noteTitle(note.path)}</button>
            {#if note.awaitingReply}<strong>{t('Awaiting your reply')}</strong>{/if}
            {#if note.due && deadline(note.due)}<strong>{deadline(note.due)} · <time>{note.due}</time></strong>{/if}
          </li>
        {/each}
        {#each flaggedTasks as task (task)}
          <li>
            <button onclick={() => openTask(task)}>{task.title || t('Untitled task')}</button>
            <strong>{deadline(task.due)} · <time>{task.due}</time></strong>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('No reply flags or upcoming deadlines.')}</p>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}

    <h3>{t('Linked people')}</h3>
    {#if timeline.people.length}
      <ul>
        {#each timeline.people as path (path)}
          <li><button title={path} onclick={() => open(path)}>{noteTitle(path)}</button></li>
        {/each}
      </ul>
    {:else}
      <p>{t('No linked people.')}</p>
    {/if}

    <h3>{t('Open tasks')}</h3>
    {#if timeline.tasks.length}
      <ul>
        {#each timeline.tasks as task (task)}
          <li>
            <button title={task.path} onclick={() => openTask(task)}>{task.title || t('Untitled task')}</button>
            {#if task.due}<span>{t('Due')} <time>{task.due}</time></span>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('No open tasks.')}</p>
    {/if}

    <h3>{t('Dated notes')}</h3>
    {#if timeline.dated.length}
      <ul>
        {#each timeline.dated as note (note.path)}
          <li>
            <time>{note.date}</time>
            <button title={note.path} onclick={() => open(note.path)}>{noteTitle(note.path)}</button>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('No dated notes.')}</p>
    {/if}
  {:else if !loading && !planning.snapshot.indexing}
    <p>{t('No records match this Base.')}</p>
  {/if}
</div>

<style>
  .contact-timeline { padding: .75rem; }
  .record, li { display: flex; flex-wrap: wrap; align-items: baseline; gap: .4rem .65rem; }
  select { max-width: min(100%, 30rem); }
  h3 { margin: 1rem 0 .35rem; font-size: 1em; }
  p, ul { margin: .35rem 0; }
  ul { padding: 0; list-style: none; }
  li { padding: .25rem 0; }
  button { overflow-wrap: anywhere; text-align: start; }
</style>
