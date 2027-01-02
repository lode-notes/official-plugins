<script lang="ts">
  import { onMount } from 'svelte';
  import { example, records, templateValues, writeRecord, type RecordRow, type Values } from './records';
  import type { PlanningState } from './state.svelte';
  import { t } from './translate';

  let { planning, project, path, open, settings = false }: {
    planning: PlanningState; project: string; path?: string; open?: (path: string) => void; settings?: boolean;
  } = $props();
  const key = $derived(`lode:records:1:${project}`);
  let template = $state(example);
  let columns = $state('');
  let showPath = $state(true);
  let error = $state('');
  let saved = $state(false);
  let pending = $state(true);
  let paths = $state.raw<string[]>([]);
  let note = $state.raw<{ path: string; source: string }>();
  export function update(next: string[] | null, loading: boolean) {
    paths = next ?? [];
    pending = loading;
  }
  onMount(async () => {
    try {
      const prefs = JSON.parse(localStorage.getItem(key) ?? '{}');
      if (typeof prefs.template === 'string') template = prefs.template;
      if (typeof prefs.columns === 'string') columns = prefs.columns;
      showPath = prefs.showPath !== false;
    } catch { error = t('Could not load record settings.'); }
    if (path) {
      try { note = { path, source: await planning.notes.read(path) }; }
      catch { error = t('Allow note access to load project data.'); }
      pending = false;
    }
  });
  const initial = $derived(templateValues(template));
  function saveSettings() {
    try {
      localStorage.setItem(key, JSON.stringify({ template, columns, showPath }));
      error = '';
      saved = true;
    } catch { error = t('Could not save record settings.'); }
  }

  const cache = new Map<string, { source: string; parsed: ReturnType<typeof records> }>();
  const blocks = $derived.by(() => {
    const docs = new Map(planning.snapshot.documents.map(d => [d.path, d]));
    const included = new Set(paths);
    for (const name of cache.keys()) if (!included.has(name)) cache.delete(name);
    return (path ? [note] : paths.map(p => docs.get(p))).flatMap(doc => {
      if (!doc || !doc.source.includes('records')) return [];
      const cached = cache.get(doc.path);
      if (cached?.source === doc.source) return [{ ...doc, ...cached.parsed }];
      const parsed = records(doc.source);
      cache.set(doc.path, { source: doc.source, parsed });
      return [{ ...doc, ...parsed }];
    });
  });
  const all = $derived(blocks.flatMap(doc => doc.rows.map(row => ({ doc, row }))));
  const types = $derived([...new Set(all.map(({row}) => String(row.values.type)))].sort());
  let type = $state('');
  let search = $state('');
  const rows = $derived(all.filter(({doc, row}) => (!type || row.values.type === type) &&
    [doc.path, ...Object.values(row.values)].some(v => String(v).toLowerCase().includes(search.trim().toLowerCase()))));
  const fields = $derived([...new Set(['type', ...columns.split(',').map(s => s.trim()).filter(Boolean),
    ...all.flatMap(({ row }) => Object.keys(row.values))])]);

  let edit = $state.raw<{ path: string; source: string; row?: RecordRow }>();
  let draft = $state<Values>({});
  let busy = $state(false);
  function begin(doc: { path: string; source: string }, row?: RecordRow) {
    edit = { path: doc.path, source: doc.source, row };
    draft = { ...(row?.values ?? initial) };
    error = '';
  }
  async function save() {
    if (!edit || busy || !String(draft.type).trim()) return;
    busy = true;
    error = '';
    try {
      const source = writeRecord(edit.source, edit.row, draft);
      if (source !== edit.source) await planning.notes.update(edit.path, edit.source, source);
      if (path) note = { path, source };
      edit = undefined;
    } catch { error = t('Could not save. Check edit access and reopen the latest note before retrying.'); }
    finally { busy = false; }
  }
</script>

<div class="record-view">
  {#if error}<p role="alert">{error}</p>{/if}
  {#if settings}
    <form oninput={() => saved = false} onsubmit={e => { e.preventDefault(); saveSettings(); }}>
      <label>{t('New record template (YAML)')}<textarea rows="7" bind:value={template}></textarea></label>
      {#if !initial}<p>{t('Use a map with a text type and text, number or boolean fields.')}</p>{/if}
      <label>{t('Show these columns first (comma-separated)')}<input bind:value={columns} /></label>
      <label><input type="checkbox" bind:checked={showPath} /> {t('Show source note column')}</label>
      <button disabled={!initial}>{t('Save')}</button>
      {#if saved}<span role="status">{t('Saved')}</span>{/if}
    </form>
  {:else if edit}
    <form onsubmit={e => { e.preventDefault(); void save(); }}>
      <strong>{edit.path}</strong>
      {#each Object.keys(draft) as field}
        <label>{field}
          {#if typeof draft[field] === 'boolean'}
            <input type="checkbox" bind:checked={draft[field]} />
          {:else if typeof edit.row?.values[field] === 'number' || (!edit.row && typeof initial?.[field] === 'number')}
            <input type="number" step="any" required bind:value={draft[field]} />
          {:else}
            <textarea rows="1" required={field === 'type'} bind:value={draft[field]}></textarea>
          {/if}
        </label>
      {/each}
      <div><button disabled={busy || !String(draft.type).trim()}>{t('Save')}</button>
        <button type="button" disabled={busy} onclick={() => { edit = undefined; error = ''; }}>{t('Cancel')}</button></div>
    </form>
  {:else}
    <div class="tools">
      {#if note}<button disabled={!initial} onclick={() => note && begin(note)}>{t('Add record')}</button>{/if}
      <select aria-label={t('Record type')} bind:value={type}>
        <option value="">{t('All record types')}</option>
        {#each types as name}<option value={name}>{name}</option>{/each}
      </select>
      <input type="search" placeholder={t('Search records')} aria-label={t('Search records')} bind:value={search} />
    </div>
    {#each blocks.filter(d => d.invalid) as doc}
      <p>{doc.path}: {t('Skipped invalid records block. Check the YAML and field types.')}</p>
    {/each}
    {#if pending || (!path && planning.snapshot.indexing)}<p>{t('Indexing notes…')}</p>{/if}
    {#if rows.length}
      <table>
        <thead><tr><th>{t('Edit')}</th>{#each fields as field}<th>{field}</th>{/each}
          {#if open && showPath}<th>{t('Source note')}</th>{/if}</tr></thead>
        <tbody>
          {#each rows as {doc, row}}
            <tr><td><button onclick={() => begin(doc,row)}>{t('Edit')}</button></td>
              {#each fields as field}<td>{row.values[field] ?? ''}</td>{/each}
              {#if open && showPath}<td><button onclick={() => open?.(doc.path)}>{doc.path}</button></td>{/if}</tr>
          {/each}
        </tbody>
      </table>
    {:else if !pending}<p>{t('No matching records.')}</p>{/if}
  {/if}
</div>

<style>
  .record-view { padding:10px; overflow:auto; max-width:100%; max-height:100%; box-sizing:border-box; }
  form { display:grid; gap:12px; max-width:42rem; }
  label { display:grid; gap:5px; overflow-wrap:anywhere; }
  label:has(input[type=checkbox]) { display:flex; align-items:center; }
  textarea,input,select { max-width:100%; min-width:0; box-sizing:border-box; }
  .tools { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px; }
  table { border-collapse:collapse; width:100%; }
  th,td { padding:7px; text-align:start; border-bottom:1px solid var(--line); white-space:pre-wrap; overflow-wrap:anywhere; min-width:5rem; }
  th { background:var(--surface); }
  [role=alert] { color:var(--danger); }
</style>
