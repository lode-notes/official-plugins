<script lang="ts">
  import type { VisualWorkspaceHost } from './host';
  import type { Visit } from './session-map';

  let { host, visits, current, restore }: {
    host: VisualWorkspaceHost; visits: Visit[]; current?: number; restore(steps: Visit[]): Promise<boolean>;
  } = $props();
  const t = $derived(host.t ?? ((text: string) => text));
  let selected = $state<number>();
  let busy = $state(false);
  let error = $state(false);
  const tree = $derived.by(() => {
    const byId = new Map(visits.map((visit) => [visit.id, { visit, children: [] as Visit[] }]));
    const roots: Visit[] = [];
    for (const visit of visits) {
      const parent = visit.parent === undefined ? undefined : byId.get(visit.parent);
      (parent?.children ?? roots).push(visit);
    }
    return { byId, roots };
  });
  const trail = $derived.by(() => {
    const steps: Visit[] = [];
    let id = selected ?? current;
    while (id !== undefined) {
      const item = tree.byId.get(id)?.visit;
      if (!item) break;
      steps.push(item);
      id = item.parent;
    }
    return steps.reverse();
  });

  async function reopen() {
    error = false;
    busy = true;
    try { error = !await restore(trail); }
    catch { error = true; }
    finally { busy = false; }
  }
</script>

{#snippet notes(items: Visit[])}
  <ul>
    {#each items as visit (visit.id)}
      {@const children = tree.byId.get(visit.id)?.children}
      <li>
        <button type="button" title={visit.path} aria-pressed={trail.at(-1)?.id === visit.id}
          aria-current={visit.id === current ? 'true' : undefined} class:trail={trail.includes(visit)}
          disabled={busy} onclick={() => { selected = visit.id; error = false; }}>{host.noteTitle(visit.path)}</button>
        {#if children?.length}{@render notes(children)}{/if}
      </li>
    {/each}
  </ul>
{/snippet}

<section>
  {#if visits.length}
    <p>{t('Indented notes show links you followed. Select a note to preview its branch.')}</p>
    {#if trail.length}
      <div class="actions">
        <p>{trail.map(({ path }) => host.noteTitle(path)).join(' → ')}</p>
        <button type="button" disabled={busy} onclick={reopen}>{t('Reopen branch')}</button>
      </div>
    {/if}
    {#if error}<p role="status">{t('Some notes could not be reopened.')}</p>{/if}
    <div class="map">{@render notes(tree.roots)}</div>
  {:else}
    <p>{t('Open a note or follow a link to start your session map.')}</p>
  {/if}
</section>

<style>
  section { display: grid; gap: .65rem; }
  p { margin: 0; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: .65rem; }
  .actions p { overflow-wrap: anywhere; }
  .map { overflow: auto; max-height: 50vh; padding: .25rem; }
  ul { list-style: none; padding: 0; margin: 0; width: max-content; }
  li { position: relative; padding-block: .18rem; }
  li ul { margin-inline-start: .65rem; border-inline-start: 1px solid var(--line); padding-inline-start: 1rem; }
  li li::before {
    content: ''; position: absolute; inset-inline-start: -1rem; top: 1.1rem;
    width: 1rem; border-block-start: 1px solid var(--line);
  }
  button { padding: .35rem .55rem; border: 1px solid var(--line); border-radius: .35rem; background: var(--surface); }
  button.trail { border-color: var(--accent); }
  button[aria-pressed='true'] { color: var(--accent); font-weight: 650; }
</style>
