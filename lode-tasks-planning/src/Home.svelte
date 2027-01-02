<script lang="ts">
  import { defaults, labels, type HomeState } from './home-state.svelte';
  import type { Host } from './plugin';
  import type { PlanningState } from './state.svelte';
  import { loadSettings } from './settings';
  import { templateDate } from './markdown';
  import { compareTasks, taskEvents } from './timeline';
  import TaskCalendar from './TaskCalendar.svelte';
  import { t } from './translate';

  let { home, planning, project, journal, settings }: {
    home: HomeState; planning: PlanningState; project: string; journal: Host['journal']; settings: boolean;
  } = $props();
  const prefs = $derived(loadSettings(project));
  const options = $derived(home.options);
  const notes = $derived(planning.snapshot.notes);
  const paths = $derived(new Set(notes.map(n => n.path)));
  const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
  const folders = $derived([...new Set(['', home.folder, ...notes.map(n => parent(n.path))])].sort());
  const folderNotes = $derived(notes.filter(n => parent(n.path) === home.folder)
    .sort((a,b) => Number(home.pins.includes(b.path)) - Number(home.pins.includes(a.path)) || a.title.localeCompare(b.title)));
  const tasks = $derived(planning.tasks.filter(task => prefs.showDone || !task.checked).sort(compareTasks));
  const events = $derived(taskEvents(tasks, prefs.dateMode));
  let month = $state(new Date());
  const today = templateDate(new Date());
  let selected = $state(today);
  let editing = $state(false);
  let query = $state('');
  let active = $state('');
  let folderSelect = $state<HTMLSelectElement>();
  $effect(() => {
    if (home.browse && folderSelect) {
      folderSelect.scrollIntoView({ block: 'nearest' });
      home.browse = 0;
    }
  });
  let failed = $state(false);
  const matches = $derived(active ? planning.snapshot.documents.filter(d =>
    d.path.toLowerCase().includes(active.toLowerCase()) || d.source.toLowerCase().includes(active.toLowerCase())) : []);

  async function go(action: () => Promise<unknown>) {
    try { failed = await action() === false; } catch { failed = true; }
  }
  function open(path: string) {
    const notes = planning.notes;
    void go(() => notes.open ? notes.open(path) : notes.openAt(path, { from: 0, to: 0, anchor: '', anchorOffset: 0 }));
  }
  function move(index: number, delta: number) {
    const [widget] = options.widgets.splice(index, 1);
    options.widgets.splice(index + delta, 0, widget);
  }
  const noop = () => {};
</script>

{#snippet row(path: string)}
  <div class="row">
    <button aria-pressed={home.pins.includes(path)} aria-label={home.pins.includes(path) ? t('Unpin from Home') : t('Pin to Home')}
      onclick={() => home.toggle(path)}>{home.pins.includes(path) ? '★' : '☆'}</button>
    <button class="link" disabled={!paths.has(path)} onclick={() => open(path)}>{path}</button>
  </div>
{/snippet}

<div class="planner-home" class:settings>
  {#if !settings}
    <header><h2>{options.title || t('Home')}</h2>
      <button onclick={() => editing = !editing}>{editing ? t('Done') : t('Customize')}</button>
    </header>
  {/if}
  {#if home.error}<p role="alert">{t('Could not save Home on this device.')}</p>{/if}
  {#if failed}<p role="alert">{t('Could not open this item.')}</p>{/if}
  {#if settings || editing}
    <div class="controls">
      <label>{t('Dashboard title')} <input bind:value={options.title} /></label>
      <label>{t('Columns')} <select bind:value={options.columns}>{#each [1,2,3,4] as n}<option value={n}>{n}</option>{/each}</select></label>
      <label>{t('List limit')} <select bind:value={options.limit}>{#each [5,10,20,50,100] as n}<option value={n}>{n}</option>{/each}</select></label>
      <label><input type="checkbox" bind:checked={options.startup} /> {t('Open Home on startup')}</label>
      <label><input type="checkbox" bind:checked={options.badges} /> {t('Show desktop pin badges')}</label>
      <label><input type="checkbox" bind:checked={options.track} /> {t('Track changes while Home is closed')}</label>
    </div>
    {#each options.widgets as widget, i (widget.id)}
      <div class="row">
        <label class="link"><input type="checkbox" bind:checked={widget.visible} /> {labels[widget.id]}</label>
        <button disabled={!i} aria-label={t('Move up')} onclick={() => move(i,-1)}>↑</button>
        <button disabled={i === options.widgets.length-1} aria-label={t('Move down')} onclick={() => move(i,1)}>↓</button>
        <label>{t('Width')} <select bind:value={widget.width}>{#each [1,2,3,4] as n}<option value={n}>{n}</option>{/each}</select></label>
        <label>{t('Height')} <select bind:value={widget.height}>{#each [1,2,3] as n}<option value={n}>{n}</option>{/each}</select></label>
      </div>
    {/each}
    <button onclick={() => home.options = defaults()}>{t('Reset dashboard settings')}</button>
  {/if}
  {#if !settings}
    {#if home.denied}<p>{t('Allow note access to load project data.')}</p>
    {:else if planning.snapshot.indexing}<p>{t('Indexing notes…')}</p>{/if}
    <main style:--columns={options.columns}>
      {#each options.widgets.filter(w => w.visible) as widget (widget.id)}
        {@const id = widget.id}
        <section style:--width={widget.width} style:grid-row={'span ' + widget.height}>
          <h3>{labels[id]}</h3>
          {#if id === 'pins'}
            {#each home.pins as path}{@render row(path)}{:else}<p>{t('Select a star beside a note to pin it.')}</p>{/each}
          {:else if id === 'folder'}
            <select aria-label={t('Folder notes')} bind:this={folderSelect} bind:value={home.folder}>
              {#each folders as folder}<option value={folder}>{folder || '/'}</option>{/each}
            </select>
            {#each folderNotes as note}{@render row(note.path)}{:else}<p>{t('No notes here.')}</p>{/each}
          {:else if id === 'recent'}
            {#each home.recent.filter(p => paths.has(p)).slice(0,options.limit) as path}{@render row(path)}
            {:else}<p>{t('New edits appear here while the planner index is active.')}</p>{/each}
          {:else if id === 'scratch'}
            <textarea aria-label={labels.scratch} placeholder={t('Saved on this device')} bind:value={home.scratch}></textarea>
          {:else if id === 'searches'}
            <form class="row" onsubmit={e => {
              e.preventDefault();
              active = query.trim();
              if (active) home.searches = [...new Set([active, ...home.searches])];
              query = '';
            }}>
              <input class="link" placeholder={t('Text or path')} aria-label={t('Text or path')} bind:value={query} />
              <button disabled={!query.trim()}>{t('Save')}</button>
            </form>
            {#each home.searches as term}
              <div class="row">
                <button class="link" aria-pressed={active === term} onclick={() => active = active === term ? '' : term}>{term}</button>
                <button aria-label={t('Remove search')} onclick={() => {
                  home.searches = home.searches.filter(s => s !== term);
                  if (active === term) active = '';
                }}>×</button>
              </div>
            {/each}
            {#if active}
              {#each matches.slice(0,options.limit) as note}{@render row(note.path)}{:else}<p>{t('No matches.')}</p>{/each}
            {/if}
          {:else if id === 'tasks'}
            {#each tasks.slice(0,options.limit) as task}
              <button class="link" title={task.path} onclick={() => go(() => planning.openTask(task))}>
                {task.checked ? '☑' : '☐'} {task.title} <small>{task.due ?? task.scheduled ?? task.start ?? ''}</small>
              </button>
            {:else}<p>{t('No tasks.')}</p>{/each}
          {:else if id === 'calendar'}
            <TaskCalendar {month} {today} {selected} {events} firstDay={prefs.weekStart}
              onmonth={date => { month = date; selected = templateDate(date); }} onselect={day => selected = day}
              ondragover={noop} ondrop={noop} ondragleave={noop} />
            {#if journal}<button onclick={() => go(() => journal!.open('daily',new Date(selected+'T12:00:00')))}>{t('Daily note')} · {selected}</button>{/if}
            {#each events.get(selected) ?? [] as event}
              <button class="link" onclick={() => go(() => planning.openTask(event.task))}>{event.task.title}</button>
            {/each}
          {/if}
        </section>
      {/each}
    </main>
  {/if}
</div>

<style>
  .planner-home { container-type:inline-size; height:100%; overflow:auto; padding:16px; box-sizing:border-box; }
  .settings { height:auto; }
  header,.controls,.row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:5px; }
  header { justify-content:space-between; }
  .controls { gap:14px; margin-bottom:16px; }
  main { --count:var(--columns); display:grid; grid-template-columns:repeat(var(--count),minmax(0,1fr)); grid-auto-rows:16rem; gap:12px; margin-top:14px; }
  section { grid-column:span min(var(--count),var(--width)); overflow:auto; background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:12px; }
  h2,h3 { margin:0 0 10px; overflow-wrap:anywhere; }
  h3 { font-size:1em; }
  p,small { color:var(--muted); }
  .link { flex:1; min-width:0; text-align:start; white-space:normal; overflow-wrap:anywhere; }
  section > .link,textarea { display:block; width:100%; }
  textarea { box-sizing:border-box; height:calc(100% - 2.5rem); resize:none; }
  select,input { max-width:100%; }
  button[aria-pressed=true] { color:var(--accent); background:var(--highlight); }
  section :global(.calendar-grid button),section :global(.other) { min-height:32px; }
  section :global(.calendar-title) { display:none; }
  @container (width < 1120px) { main { --count:min(3,var(--columns)); } }
  @container (width < 840px) { main { --count:min(2,var(--columns)); } }
  @container (width < 560px) { main { --count:1; } }
</style>
