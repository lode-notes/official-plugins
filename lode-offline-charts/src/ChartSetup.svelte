<script lang="ts">
  import { t } from '../../shared/translate.js';
  import { untrack } from 'svelte';
  import { chartFileFormat } from './source.ts';
  import type { ChartFileReader } from './chart-file';
  import { chartDraft, chartFileDataset, chartTypes } from './data';
  import type { ChartEdit, ChartSelection, ChartType, Dataset } from './data';

  let { note, selection, project, reader, paths, defaultType, preferFile, oninsert, oncancel }: {
    note: string;
    selection: ChartSelection;
    project: string;
    reader: ChartFileReader;
    paths: readonly string[];
    defaultType: ChartType;
    preferFile: boolean;
    oninsert: (changes: ChartEdit[]) => boolean;
    oncancel: () => void;
  } = $props();
  const draft = untrack(() => chartDraft(note, selection));
  let source = $state<'table' | 'file'>(untrack(() => draft.table && !preferFile ? 'table' : 'file'));
  let filePath = $state('');
  let dataset = $state.raw<Dataset>();
  let type = $state<ChartType>(untrack(() => defaultType));
  let x = $state(0);
  let y = $state(1);
  let reading = $state(false);
  let error = $state('');
  const columns = $derived((source === 'table' ? draft.table : dataset)?.columns ?? []);
  const labels = { bar: 'Bar', line: 'Line', scatter: 'Scatter' };

  $effect(() => {
    const path = filePath.trim();
    const useFile = source === 'file';
    dataset = undefined;
    error = '';
    reading = false;
    x = 0;
    y = 1;
    if (!path || !useFile) return;
    const format = chartFileFormat(path);
    if (!format) {
      error = t('Enter a project-relative CSV or TSV path, such as Data/spending.tsv.');
      return;
    }
    reading = true;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await reader.readChartFile(path);
        if (active && result) dataset = chartFileDataset(result.text, format);
      } catch (failure) {
        if (active) error = failure instanceof Error ? failure.message : 'Could not read this data file. Check the path and try again.';
      } finally {
        if (active) reading = false;
      }
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!columns[x] || !columns[y] || x === y) return;
    try {
      if (!oninsert(draft.insert({ type, x: columns[x], y: columns[y] }, source === 'file' ? filePath.trim() : undefined))) {
        error = t('The note changed while this dialog was open. Close the dialog and try again.');
      }
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    }
  }
</script>

<form class="chart-setup" onsubmit={submit}>
  <label for="chart-source">{t('Data source')}</label>
  <select id="chart-source" bind:value={source}>
    <option value="table" disabled={!draft.table}>{t('Selected Markdown table')}</option>
    <option value="file">{t('Local CSV or TSV')}</option>
  </select>
  {#if source === 'file'}
    <label for="chart-file">{t('CSV or TSV path in')} {project}</label>
    <input id="chart-file" type="text" list="chart-files" bind:value={filePath} placeholder="Data/spending.tsv" autocomplete="off" aria-describedby="chart-file-help" required />
    <datalist id="chart-files">
      {#each paths as path (path)}<option value={path}></option>{/each}
    </datalist>
    <p id="chart-file-help" class="muted">{t('Use a UTF-8 file with a header row. The chart updates when the file changes.')}</p>
  {:else if draft.table}
    <p class="muted">{t('The chart appears below the table and updates with it.')}</p>
  {:else}
    <p class="muted">{t('Click inside a Markdown table or choose a project CSV or TSV file.')}</p>
  {/if}
  {#if reading}<p class="muted" role="status">{t('Reading data columns…')}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if columns.length === 1}<p class="muted">{t('A chart needs at least two columns.')}</p>{/if}
  <label for="chart-type">{t('Chart type')}</label>
  <select id="chart-type" bind:value={type}>
    {#each chartTypes as kind (kind)}<option value={kind}>{labels[kind]}</option>{/each}
  </select>
  <div class="chart-axes">
    <label>{t('X axis')}<select bind:value={x} disabled={columns.length < 2}>
      {#each columns as col, index}<option value={index}>{col.name || `Column ${index + 1}`}{col.occurrence > 1 ? ` (${col.occurrence})` : ''}</option>{/each}
    </select></label>
    <label>{t('Y axis')}<select bind:value={y} disabled={columns.length < 2}>
      {#each columns as col, index}<option value={index}>{col.name || `Column ${index + 1}`}{col.occurrence > 1 ? ` (${col.occurrence})` : ''}</option>{/each}
    </select></label>
  </div>
  {#if columns.length >= 2 && x === y}<p class="muted">{t('Use a different column for each axis.')}</p>{/if}
  <p class="muted">{type === 'scatter' ? 'Both axes need numbers.' : 'X follows row order. Y needs numbers.'}</p>
  <footer class="modal-actions">
    <button type="button" class="secondary" onclick={oncancel}>{t('Cancel')}</button>
    <button type="submit" class="primary" disabled={!columns[x] || !columns[y] || x === y || reading}>{t('Insert chart')}</button>
  </footer>
</form>

<style>
  .chart-setup { display: grid; gap: 10px; }
  .chart-axes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem; }
  .chart-axes label { display: grid; gap: .35rem; min-width: 0; }
</style>
