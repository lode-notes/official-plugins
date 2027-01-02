<script lang="ts">
  import { untrack } from 'svelte';
  import { loadSettings, saveSettings, type GraphFilters, type SavedGraphView } from './settings';
  import GraphDisplayControls from './GraphDisplayControls.svelte';
  import type { VisualWorkspaceHost } from './host';

  let { project, host }: { project: string; host: VisualWorkspaceHost } = $props();
  const t = $derived(host.t ?? ((message: string) => message));
  let visual = $state(untrack(() => loadSettings(project)));
  let graphView = $state<SavedGraphView>(untrack(() => ({ name: '', ...visual.filters })));
  let editing = $state('');
  let status = $state('');
  let error = $state('');

  function run(action: () => void) {
    status = error = '';
    try { action(); status = t('Settings saved.'); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    run(() => saveSettings(project, {
      ...visual, grouping: visual.grouping.trim() || 'status', views: loadSettings(project).views,
    }));
  }

  function uniqueName(name: string, items: { name: string }[]) {
    const trimmed = name.trim();
    if (!trimmed || items.some((item) => item.name !== editing && item.name.toLowerCase() === trimmed.toLowerCase())) {
      throw new Error(t('Enter a unique name.'));
    }
    return trimmed;
  }

  function editView(item?: SavedGraphView) {
    editing = item?.name ?? '';
    graphView = item ? { ...item } : { name: '', ...visual.filters };
  }

  function saveView(event: SubmitEvent) {
    event.preventDefault();
    run(() => {
      const current = loadSettings(project);
      const name = uniqueName(graphView.name, current.views);
      const views = [...current.views.filter((item) => item.name !== editing), { ...graphView, name }];
      saveSettings(project, { ...current, views });
      visual.views = views;
      editing = name;
    });
  }

  function removeView() {
    run(() => {
      const current = loadSettings(project);
      const views = current.views.filter(({ name }) => name !== editing);
      saveSettings(project, { ...current, views });
      visual.views = views;
      editView();
    });
  }
</script>

{#snippet graphFields(filters: GraphFilters)}
  <label>{t('Filter by name or path')} <input bind:value={filters.query} maxlength="200" /></label>
  <label><input type="checkbox" bind:checked={filters.tags} /> {t('Show tags')}</label>
  <label><input type="checkbox" bind:checked={filters.attachments} /> {t('Show attachments')}</label>
  {#if host.supportsUnresolvedLinks}
    <label><input type="checkbox" bind:checked={filters.unresolved} /> {t('Show unresolved links')}</label>
  {/if}
  <label>{t('Orphan notes')} <select bind:value={filters.orphans}>
    <option value="all">{t('Show all nodes')}</option><option value="hide">{t('Hide orphans')}</option><option value="only">{t('Only orphans')}</option>
  </select></label>
  <label>{t('Local graph hops')} <input type="number" bind:value={filters.hops} min="1" max="5" step="1" required /></label>
  <details>
    <summary>{t('Display and forces')}</summary>
    <GraphDisplayControls bind:value={filters.display} {t} />
  </details>
{/snippet}

<form class="plugin-fields" onsubmit={save}>
  <label>{t('Property board grouping')} <input bind:value={visual.grouping} maxlength="120" required /></label>
  <label><input type="checkbox" bind:checked={visual.editCanvasOnOpen} /> {t('Open Canvas tabs in edit mode')}</label>
  <fieldset class="plugin-fields"><legend>{t('Default graph filters')}</legend>{@render graphFields(visual.filters)}</fieldset>
  <button class="primary" type="submit">{t('Save settings')}</button>
</form>

<form class="plugin-fields saved-views" onsubmit={saveView}>
    <label>{t('Saved graph view')} <select value={editing} onchange={(event) => editView(visual.views.find(({ name }) => name === event.currentTarget.value))}>
      <option value="">{t('New view')}</option>
      {#each visual.views as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
    </select></label>
    <label>{t('View name')} <input bind:value={graphView.name} maxlength="80" required /></label>
    {@render graphFields(graphView)}
    <div class="actions">
      <button type="submit" class="primary">{t('Save view')}</button>
      {#if editing}<button type="button" class="secondary" onclick={removeView}>{t('Remove view')}</button>{/if}
    </div>
  </form>

{#if error}<p class="modal-error" role="alert">{error}</p>{/if}
{#if status}<p role="status">{status}</p>{/if}

<style>
  .plugin-fields { display: grid; gap: 8px; min-width: 0; }
  .plugin-fields label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .plugin-fields :is(input, select) { max-width: 100%; }
  .plugin-fields fieldset { padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
  .saved-views { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--line); }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
