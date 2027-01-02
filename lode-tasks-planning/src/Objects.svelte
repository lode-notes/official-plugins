<script lang="ts">
  import { untrack } from 'svelte';
  import { objectPreferences } from './inspect';
  import { queryObjects, type NoteObject } from './objects';
  import type { PlanningState } from './state.svelte';
  import { t } from './translate';

  let { planning, project, source, settings = false }: {
    planning: PlanningState; project: string; source?: string; settings?: boolean;
  } = $props();
  const key = untrack(() => `lode:objects:1:${project}`);
  let prefs = $state(untrack(() => objectPreferences(project)));
  let message = $state('');
  let query = $state(untrack(() => source?.trim() ?? prefs.query));
  let graph = $state(untrack(() => source === undefined && prefs.graph));
  let limit = $state(untrack(() => prefs.limit));
  const kinds = { bullet: t('List item'), paragraph: t('Paragraph'), table: t('Data table'), record: t('Data record') };
  const matches = $derived(queryObjects(planning.objects, query));
  let selected = $state.raw<NoteObject>();
  let panel: HTMLDivElement;
  const focus = $derived(selected && planning.objects.includes(selected) ? selected : matches[0]);
  const edges = $derived(planning.edges.filter(e => (prefs.plain || e.label !== 'link') &&
    (e.from === focus || (prefs.incoming && e.to === focus))));
  const title = (item: NoteObject) => item.name || item.text.slice(0, 100);
  function choose(item: NoteObject) {
    selected = item;
    graph = true;
    message = '';
    panel.scrollTop = 0;
  }
  async function jump(item: NoteObject | { path: string }) {
    const { notes } = planning;
    try {
      message = '';
      if ('anchor' in item) {
        const { from, to, anchor } = item;
        await notes.openAt(item.path, { from, to, anchor, anchorOffset: 0 });
      } else if (notes.open) {
        if (!await notes.open(item.path)) throw Error();
      } else await notes.openAt(item.path, { from: 0, to: 0, anchor: '', anchorOffset: 0 });
    } catch { message = t('Could not open this item.'); }
  }
</script>

<div bind:this={panel} class="object-explorer" class:embedded={source !== undefined}>
  {#if settings}
    <form onsubmit={e => {
      e.preventDefault();
      try { localStorage.setItem(key, JSON.stringify(prefs)); message = t('Saved'); }
      catch { message = t('Could not save object settings.'); }
    }}>
      <label>{t('Default object query')} <input bind:value={prefs.query} /></label>
      <label>{t('Results per page')} <select bind:value={prefs.limit}>
        {#each [10,25,50,100] as n}<option value={n}>{n}</option>{/each}
      </select></label>
      <label><input type="checkbox" bind:checked={prefs.graph} /> {t('Show graph on open')}</label>
      <label><input type="checkbox" bind:checked={prefs.incoming} /> {t('Show incoming relationships')}</label>
      <label><input type="checkbox" bind:checked={prefs.plain} /> {t('Include unlabeled links')}</label>
      <label><input type="checkbox" bind:checked={prefs.paths} /> {t('Show source paths')}</label>
      <strong>{t('Index inspector')}</strong>
      <label><input type="checkbox" bind:checked={prefs.context} /> {t('Show surrounding tags')}</label>
      <label><input type="checkbox" bind:checked={prefs.source} /> {t('Expand source text')}</label>
      <label><input type="checkbox" bind:checked={prefs.excluded} /> {t('Include excluded blocks when browsing a note')}</label>
      <button>{t('Save')}</button>
    </form>
  {:else}
    <div class="tools">
      <input type="search" aria-label={t('Query objects')} placeholder={t('kind:bullet #project rel:owns')}
        bind:value={query} oninput={() => { selected = undefined; limit = prefs.limit; }} />
      <button aria-pressed={graph} onclick={() => graph = !graph}>{t('Object graph')}</button>
      <small>{matches.length}</small>
    </div>
    {#if planning.snapshot.indexing}<p>{t('Indexing notes…')}</p>{/if}
    {#if graph && focus}
      {@const center = focus}
      <div class="network" role="group" aria-label={t('Object graph')}>
        <button class="node center" title={center.path} onclick={() => jump(center)}>
          <small>{kinds[center.kind]}</small>{title(center)}
        </button>
        <div class="branches">
          {#each edges as edge}
            {@const outgoing = edge.from === center}
            {@const other = outgoing ? edge.to : edge.from}
            <div class="branch">
              <div class="edge">
                <span>{edge.label}</span>
                <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M0 6H100" stroke="currentColor" />
                  <path d={outgoing ? 'M100 6L90 1V11Z' : 'M0 6L10 1V11Z'} fill="currentColor" />
                </svg>
              </div>
              {#if other}
                <button class="node" title={other.path} onclick={() => 'anchor' in other ? choose(other) : jump(other)}>
                  {'anchor' in other ? title(other) : other.path}
                </button>
              {:else}
                <span class="node">{edge.target}<small>{edge.to === null ? t('Ambiguous target') : t('Unresolved target')}</small></span>
              {/if}
            </div>
          {:else}<small>{t('No relationships found.')}</small>{/each}
        </div>
      </div>
    {/if}
    {#each matches.slice(0,limit) as item}
      <div class="result">
        <button class="source" onclick={() => jump(item)}>
          <small>{kinds[item.kind]} {prefs.paths ? item.path : ''}</small>
          {item.text.slice(0,300)}
        </button>
        <button aria-pressed={graph && focus === item} onclick={() => choose(item)}>{t('Explore')}</button>
      </div>
    {:else}{#if !planning.snapshot.indexing}<p>{t('No matches.')}</p>{/if}{/each}
    {#if matches.length > limit}<button onclick={() => limit += prefs.limit}>{t('Show more')}</button>{/if}
  {/if}
  {#if message}<p role="status">{message}</p>{/if}
</div>

<style>
  .object-explorer { padding:12px; max-height:100%; overflow:auto; box-sizing:border-box; }
  .embedded { max-height:30rem; border:1px solid var(--line); border-radius:8px; }
  form,.branches { display:grid; gap:10px; }
  .branches { max-height:19rem; overflow:auto; padding:5px 5px 5px 0; border-inline-start:1px solid var(--accent); }
  .result,.tools { display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:5px 0; }
  .result { border-top:1px solid var(--line); }
  .source,.tools input { flex:1; min-width:8rem; text-align:start; }
  .source,.node,.edge { overflow-wrap:anywhere; white-space:normal; height:auto; }
  .network,.branch { display:grid; grid-template-columns:34% minmax(0,1fr); align-items:center; }
  .network { grid-template-columns:32% 5% minmax(0,1fr); margin:10px 0; padding:12px; border-radius:12px; background:var(--surface); }
  .network::before { content:''; grid-area:1/2; border-top:1px solid var(--accent); }
  .branch { align-items:stretch; }
  .node { border:1px solid var(--line); padding:10px; border-radius:12px; text-align:center; }
  .center,button[aria-pressed=true] { background:var(--highlight); border-color:var(--accent); }
  .edge { color:var(--accent); text-align:center; font-size:.85em; display:grid; align-content:center; padding-bottom:1em; }
  svg { display:block; width:100%; height:12px; }
  small { display:block; color:var(--muted); }
</style>
