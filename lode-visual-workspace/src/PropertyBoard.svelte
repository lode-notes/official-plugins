<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { VisualWorkspaceHost } from './host';
  import { boardColumns } from './notes';
  import type { BoardRow } from './notes';

  let { host, grouping = 'status', onopen }: {
    host: VisualWorkspaceHost; grouping?: string; onopen: (path: string) => void;
  } = $props();

  const t = $derived(host.t ?? ((message: string) => message));

  let notes = $state.raw<string[]>();
  onDestroy(untrack(() => host.watchNotes((paths) => { notes = paths; })));
  let rows = $state.raw<BoardRow[]>();
  let skipped = $state(0);
  let error = $state('');
  let refresh = $state(0);
  let query = $state('');
  let property = $state(untrack(() => grouping));
  let page = $state(0);
  const boardPageSize = 150;
  const columns = $derived(rows ? boardColumns(rows, property, query) : []);
  const matchedCards = $derived(columns.reduce((count, [, cards]) => count + cards.length, 0));
  const boardPages = $derived(Math.max(1, Math.ceil(matchedCards / boardPageSize)));
  const boardPage = $derived(Math.min(page, boardPages - 1));
  const visibleColumns = $derived.by(() => {
    let start = 0;
    return columns.flatMap(([label, cards]) => {
      const from = boardPage * boardPageSize - start;
      const to = from + boardPageSize;
      start += cards.length;
      if (from >= cards.length || to <= 0) return [];
      return [{ label, count: cards.length, cards: cards.slice(Math.max(0, from), to) }];
    });
  });
  const properties = $derived([...new Set(['status', ...rows?.flatMap(({ fields }) => fields.flatMap(({ name, value }) => value && value.type !== 'list' ? [name] : [])) ?? []])].sort());
  const propertyId = $props.id();

  $effect(() => {
    if (!notes) return;
    const paths = [...notes].sort((a, b) => host.noteTitle(a).localeCompare(host.noteTitle(b)) || a.localeCompare(b));
    void refresh;
    const job = new AbortController();
    const { signal } = job;
    rows = undefined;
    skipped = 0;
    error = '';

    async function load() {
      const result: BoardRow[] = [];
      let misses = 0;
      // Read a few notes at a time. Keep metadata only and stop when the view closes.
      for (let offset = 0; offset < paths.length; offset += 8) {
        signal.throwIfAborted();
        const batch = await Promise.all(paths.slice(offset, offset + 8).map(async (path): Promise<BoardRow> => {
          try {
            const fields = await host.properties(path, signal);
            if (fields) return { path, fields };
          } catch { /* Keep inaccessible notes visible in the ungrouped column. */ }
          misses++;
          return { path, fields: [] };
        }));
        result.push(...batch);
      }
      signal.throwIfAborted();
      rows = result;
      skipped = misses;
    }
    void untrack(load).catch((failure) => {
      if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    });
    return () => job.abort();
  });

  function search(event: Event) {
    query = (event.currentTarget as HTMLInputElement).value;
    page = 0;
  }
</script>

<div class="visual-views">
  <p class="muted">{t('Group notes by property. Open a card to edit its properties.')}</p>
  <div class="toolbar">
    <input type="search" placeholder={t('Filter by note name or path')} aria-label={t('Filter by note name or path')} value={query} oninput={search} />
    <label for={propertyId}>{t('Group by')}</label>
    <input class="property" id={propertyId} list={`${propertyId}-choices`} bind:value={property} oninput={() => page = 0} />
    <datalist id={`${propertyId}-choices`}>
      {#each properties as name (name)}<option value={name}></option>{/each}
    </datalist>
    <button class="secondary" onclick={() => refresh++}>{t('Refresh board')}</button>
  </div>

  {#if error}<p role="alert">{error}</p>
  {:else if rows}
    <div class="summary" role="status">{matchedCards} {t('of')} {rows.length} {t('notes')}{skipped ? ` · ${skipped} with unavailable properties` : ''}</div>
    {#if visibleColumns.length}
      <div class="board">
        {#each visibleColumns as { label, cards, count } (label)}
          <section class="column" aria-label={label ?? 'No value'}>
            <h3>{label ?? 'No value'} <small>{count}</small></h3>
            {#each cards as { path } (path)}
              <button class="note-card" title={path} onclick={() => onopen(path)}><strong>{host.noteTitle(path)}</strong>
                {#if host.parentPath(path)}<small>{host.parentPath(path)}</small>{/if}
              </button>
            {/each}
          </section>
        {/each}
      </div>
      {#if boardPages > 1}
        <div class="pagination" aria-label={t('Result pages')}>
          <button class="secondary" disabled={boardPage === 0} onclick={() => page = boardPage - 1}>{t('Previous')}</button>
          <span>{t('Page')} {boardPage + 1} {t('of')} {boardPages}</span>
          <button class="secondary" disabled={boardPage + 1 === boardPages} onclick={() => page = boardPage + 1}>{t('Next')}</button>
        </div>
      {/if}
    {:else}<p class="muted">{rows.length ? 'No notes match the filter.' : 'This project has no Markdown notes.'}</p>{/if}
  {:else}<p class="muted" role="status">{t('Reading note properties…')}</p>{/if}
</div>

<style>
  .visual-views { display: flex; flex-direction: column; gap: 9px; padding: 0 16px; min-height: 320px; height: min(660px, 70vh); }
  p { margin: 0; }
  .toolbar, .pagination { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
  .toolbar input { border: 1px solid var(--line); border-radius: 6px; background: var(--field); padding: 7px; min-width: 0; }
  .toolbar input[type='search'] { width: min(255px, 100%); }
  .toolbar .property { width: 8rem; }
  .summary { color: var(--muted); font-size: .85rem; }
  .board { display: flex; gap: 10px; flex: 1; min-height: 0; overflow: auto; align-items: flex-start; padding: 1px 2px 5px; }
  .column { display: grid; gap: 7px; flex: 0 0 215px; min-width: 0; background: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 8px; }
  .column h3 { display: flex; gap: 6px; align-items: baseline; justify-content: space-between; margin: 0 0 2px; font-size: .95rem; overflow-wrap: anywhere; }
  .note-card { display: grid; text-align: left; gap: 3px; border: 1px solid var(--line); border-radius: 6px; padding: 7px; background: var(--surface); overflow-wrap: anywhere; }
  .note-card:hover { border-color: var(--accent); }
  small { color: var(--muted); }
</style>
