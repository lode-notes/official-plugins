<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { reportDefaults, schemaReport } from './schema-report';
  import type { PlanningState } from './state.svelte';
  import { t } from './translate';

  let { planning, project, settings }: { planning: PlanningState; project: string; settings: boolean } = $props();
  const key = untrack(() => `lode:schema-report:1:${project}`);
  const options = $state({ ...reportDefaults });
  let tags = $state.raw<readonly { key: string; paths: readonly string[] }[]>([]);
  let message = $state('');
  let filter = $state('');
  let shown = $state(100);
  const problems = {
    schema: t('Invalid, duplicate or cyclic schema. Check parent tags.'),
    yaml: t('Invalid YAML or missing record type'),
    conflict: t('Applied schemas disagree'),
    missing: t('Required field is missing or empty'),
    value: t('Invalid field value'),
    wrong: t('Link points to the wrong type'),
    unknown: t('Missing or invalid link target'),
    ambiguous: t('Ambiguous target'),
  };
  onMount(() => {
    try { Object.assign(options, JSON.parse(localStorage.getItem(key) ?? '{}')); }
    catch { message = t('Could not load validation settings.'); }
    if (settings) return;
    try {
      if (planning.notes.watchTags) return planning.notes.watchTags(next => tags = next);
    } catch { /* Frontmatter and record types remain available. */ }
    message = t('Inline tags unavailable. Checking YAML only.');
  });
  const result = $derived(settings || planning.snapshot.indexing ? undefined :
    schemaReport(planning.snapshot.documents, tags, options));
  const matches = $derived(result?.issues.filter(({entry, problem, field, expected}) =>
    [entry.path, entry.name, ...entry.tags, problems[problem], field, expected].join(' ').toLowerCase().includes(filter.trim().toLowerCase())) ?? []);
  async function jump(path: string, from: number) {
    const source = planning.snapshot.documents.find(d => d.path === path)?.source ?? '';
    const anchor = source.slice(from).split('\n', 1)[0];
    try { await planning.notes.openAt(path, { from, to: from + anchor.length, anchor, anchorOffset: 0 }); }
    catch { message = t('Could not open this item.'); }
  }
</script>

<div class="schema-report">
  {#if settings}
    <label><input type="checkbox" bind:checked={options.notes} /> {t('Check tagged notes')}</label>
    <label><input type="checkbox" bind:checked={options.records} /> {t('Check fenced records')}</label>
    <label><input type="checkbox" bind:checked={options.requireAll} /> {t('Require every declared field')}</label>
    <label><input type="checkbox" bind:checked={options.links} /> {t('Check link target types')}</label>
    <button disabled={!options.notes && !options.records} onclick={() => {
      try { localStorage.setItem(key, JSON.stringify(options)); message = t('Saved'); }
      catch { message = t('Could not save validation settings.'); }
    }}>{t('Save')}</button>
  {:else if result}
    <strong>{t('Schemas')}: {result.schemas} · {t('Checked')}: {result.checked} · {t('Issues')}: {result.issues.length}</strong>
    {#if planning.snapshot.skipped}<p>{t('Not indexed')}: {planning.snapshot.skipped}</p>{/if}
    {#if !result.schemas}<p>{t('No usable tag schemas found.')}</p>{/if}
    {#if result.issues.length}
      <input type="search" aria-label={t('Filter issues')} placeholder={t('Filter issues')} bind:value={filter} />
      {#each matches.slice(0, shown) as {entry, problem, field, expected}}
        <button class="issue" onclick={() => jump(entry.path, entry.from)}>
          <small>{entry.path} · {entry.name || entry.tags.join(', ')}</small>
          <strong>{field}</strong> {problems[problem]}
          {#if problem === 'value'}<code>{JSON.stringify(entry.values[field])?.slice(0, 100)}</code>{/if}
          {expected ? ' · ' + expected : ''}
        </button>
      {:else}<p>{t('No matches.')}</p>{/each}
      {#if matches.length > shown}<button onclick={() => shown += 100}>{t('Show more')}</button>{/if}
    {/if}
  {:else}<p>{t('Indexing notes…')}</p>{/if}
  {#if message}<p role="status">{message}</p>{/if}
</div>

<style>
  .schema-report { display:grid; gap:10px; max-height:100%; overflow:auto; padding:14px; box-sizing:border-box; }
  .issue { height:auto; padding:10px; text-align:start; white-space:normal; overflow-wrap:anywhere; border-bottom:1px solid var(--line); }
  small { display:block; color:var(--muted); }
</style>
