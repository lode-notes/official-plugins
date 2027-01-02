<script lang="ts">
  import { untrack } from 'svelte';
  import { atCursor, included, inspectDetails, inspectNote, kind, objectPreferences, raw, type Capture, type Item } from './inspect';
  import type { PlanningState } from './state.svelte';
  import { t } from './translate';

  let { planning, project, capture, close }: {
    planning: PlanningState; project: string; capture?: Capture | null; close: () => void;
  } = $props();
  const prefs = untrack(() => objectPreferences(project));
  const labels = { task: t('Task'), bullet: t('List item'), paragraph: t('Paragraph'), table: t('Data table'), record: t('Data record') };
  const tags = (values: readonly string[]) => values.map(v => '#' + v).join(' ') || '—';
  let path = $state(untrack(() => capture?.path ?? ''));
  let cursor = $state(untrack(() => !!capture));
  let filter = $state('');
  let category = $state('');
  let limit = $state(prefs.limit);
  let selected = $state.raw<Item>();
  let error = $state('');
  const docs = $derived(new Map(planning.snapshot.documents.map(d => [d.path,d.source])));
  const source = $derived(cursor && capture ? capture.markdown : docs.get(path));
  const rows = $derived.by(() => {
    if (!path) return [...planning.tasks, ...planning.objects];
    if (source === undefined) return [];
    const items = inspectNote(path,source);
    if (cursor && capture) return atCursor(items,source,capture.ranges[capture.mainIndex].head);
    return prefs.excluded ? items : items.filter(included);
  });
  const matches = $derived(rows.filter(i => (!category || kind(i) === category) &&
    (!filter || `${i.path} ${raw(i)}`.toLowerCase().includes(filter.toLowerCase()))));
  const item = $derived(selected && matches.includes(selected) ? selected : matches[0]);
  const details = $derived(item && inspectDetails(item, source ?? docs.get(item.path) ?? ''));
  async function jump(i: Item) {
    try {
      await planning.notes.openAt(i.path, { from: i.from, to: i.to, anchor: raw(i), anchorOffset: 0 });
      close();
    } catch { error = t('Could not open this item.'); }
  }
</script>

<div class="index-inspector">
  {#if capture === null}<p>{t('Place the cursor in Source mode or Live Preview and allow editor access.')}</p>
  {:else}
  {#if planning.snapshot.indexing}<p>{t('Indexing notes…')}</p>{/if}
  {#if planning.snapshot.skipped}<p>{t('Not indexed')}: {planning.snapshot.skipped}</p>{/if}
  {#if capture && cursor}
    <small>{capture.path} · {capture.ranges[capture.mainIndex].head}</small>
    <button onclick={() => cursor = false}>{t('Browse indexed note')}</button>
    {#if docs.get(path) !== capture.markdown}
      <p>{t('Showing editor text. The indexed copy differs or is unavailable.')}</p>
    {/if}
  {:else}
    <div class="controls">
      <select aria-label={t('Source note')} bind:value={path}>
        <option value="">{t('All indexed notes')}</option>
        {#each docs.keys() as name}<option value={name}>{name}</option>{/each}
      </select>
      <select aria-label={t('Record type')} bind:value={category}>
        <option value="">{t('All record types')}</option>
        {#each Object.entries(labels) as [key,label]}<option value={key}>{label}</option>{/each}
      </select>
      <input type="search" bind:value={filter} aria-label={t('Text or path')} placeholder={t('Text or path')} />
    </div>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if item && details}
    <div class="results">
      {#each matches.slice(0,limit) as row}
        <button aria-pressed={item === row} onclick={() => selected = row}>
          <strong>{labels[kind(row)]}</strong> · {row.path} · {raw(row).slice(0,90)}
        </button>
      {/each}
      {#if matches.length > limit}<button onclick={() => limit += prefs.limit}>{t('Show more')}</button>{/if}
    </div>
    {#if !included(item)}
      <p>{kind(item) === 'record' ? t('Excluded from object queries: no name, title or ID.') : t('Excluded from object queries: no direct tag.')}</p>
    {/if}
    <button onclick={() => jump(item)}>{t('Open source')} · {details.position}</button>
    <div>{t('Source range')} <code>[{item.from}, {item.to})</code></div>
    <div>{t('Direct tags')}: {tags(item.tags)}</div>
    {#if details.hierarchy.length}
      <div>{'parts' in item ? t('Inherited task query tags') : t('Parent tags (exact queries do not match)')}: {tags(details.hierarchy)}</div>
    {/if}
    {#if prefs.context && (details.note.length || details.parents.length)}
      <small>{t('Context only, not query tags')}</small>
      <div>{t('Note tags')}: {tags(details.note)}</div>
      <div>{t('Heading and list tags')}: {tags(details.parents)}</div>
    {/if}
    <strong>{t('Fields')}</strong>
    <pre>{JSON.stringify(details.fields,null,2)}</pre>
    {#each details.ranges as r}<code>{r.key} [{r.from}, {r.to})</code>{/each}
    {#if 'links' in item}
      {#each item.links as link}<div>{link.label} → {link.target}</div>{/each}
    {/if}
    <details open={prefs.source}><summary>{t('Source text')}</summary><pre>{raw(item)}</pre></details>
  {:else if !planning.snapshot.indexing}
    <p>{cursor ? t('No paragraph, list item, table or supported record at the cursor.') : t('No matches.')}</p>
  {/if}
  {/if}
</div>

<style>
  .index-inspector { display:grid; grid-template-columns:minmax(0,1fr); gap:8px; max-height:70vh; overflow:auto; overflow-wrap:anywhere; }
  .controls { display:flex; flex-wrap:wrap; gap:6px; }
  input,select { min-width:0; max-width:100%; flex:1 1 9rem; }
  .results { overflow:auto; max-height:20vh; }
  button { text-align:start; width:100%; white-space:normal; height:auto; padding:6px; }
  button[aria-pressed=true] { background:var(--highlight); }
  pre { white-space:pre-wrap; margin:0; padding:8px; background:var(--surface); }
  small { color:var(--muted); }
</style>
