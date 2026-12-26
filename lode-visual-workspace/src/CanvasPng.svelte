<script lang="ts" module>
  import { mount, unmount } from 'svelte';
  import CanvasPng from './CanvasPng.svelte';
  import { renderCanvasPng, type CanvasImageBoard, type CanvasImageView } from './canvas-png';
  import type { CanvasMountContext, ProjectFiles, VisualWorkspaceHost } from './host';

  interface ExportSource {
    host: VisualWorkspaceHost;
    context: CanvasMountContext;
    files?: ProjectFiles;
    paths: ReadonlySet<string>;
    board: CanvasImageBoard;
    view?: CanvasImageView;
    surface: HTMLElement;
  }

  export function openCanvasPng(source: ExportSource) {
    return source.host.openDialog({
      title: source.host.t?.('Export Canvas as PNG') ?? 'Export Canvas as PNG',
      mount(root, { close }) {
        const view = mount(CanvasPng, { target: root, props: { ...source, close } });
        return () => { void unmount(view); };
      },
    });
  }
</script>

<script lang="ts">
  import { onMount } from 'svelte';

  let { host, context, files, paths, board, view, surface, close }: ExportSource & { close(): void } = $props();
  const t = (message: string) => host.t?.(message) ?? message;
  const controller = new AbortController();
  const signal = controller.signal;
  const stop = () => { controller.abort(); close(); };
  onMount(() => {
    const project = context.signal;
    const abort = () => controller.abort();
    if (project.aborted) abort();
    project.addEventListener('abort', abort, { once: true });
    return () => { project.removeEventListener('abort', abort); abort(); };
  });
  let scope = $state('board');
  let scale = $state(1);
  let masked = $state(false);
  let exporting = $state(false);
  let status = $state('');
  let error = $state('');

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (exporting) return;
    exporting = true;
    status = error = '';
    try {
      const { png, omitted } = await renderCanvasPng(board, scope === 'viewport' ? view : undefined, scale, masked, surface, paths, host, signal);
      const path = context.path;
      if (host.saveCanvasPng) {
        if (!await host.saveCanvasPng(path, png, signal)) return;
        status = t('PNG saved.');
      } else {
        if (!files) throw new Error(t('Allow writing project attachments before saving a PNG.'));
        const name = `${host.fileName(path).replace(/\.canvas$/iu, '')}.png`;
        const saved = await files.importFile(host.parentPath(path), new File([png], name, { type: 'image/png' }));
        status = `${t('PNG saved to the project:')} ${saved}`;
      }
      if (omitted) status += ` ${t('Some card content could not be loaded.')}`;
    } catch (failure) {
      if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    } finally { exporting = false; }
  }
</script>

<form onsubmit={save}>
  <fieldset disabled={exporting}>
    <label>{t('Area')}
      <select bind:value={scope}>
        <option value="board">{t('Full board')}</option>
        <option value="viewport" disabled={!view?.width || !view.height}>{t('Current viewport')}</option>
      </select>
    </label>
    <label>{t('Scale')}
      <select bind:value={scale}>
        {#each [.25, .5, 1, 2, 3] as factor (factor)}
          <option value={factor}>{factor}×</option>
        {/each}
      </select>
    </label>
    <label><input type="checkbox" bind:checked={masked} /> {t('Mask text and images')}</label>
  </fieldset>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  <footer>
    <button type="button" class="secondary" onclick={stop}>{t('Close')}</button>
    <button type="submit" disabled={exporting}>{exporting ? t('Exporting…') : host.saveCanvasPng ? t('Save PNG') : t('Save PNG to project')}</button>
  </footer>
</form>

<style>
  form, fieldset { display: grid; gap: 12px; }
  fieldset { margin: 0; padding: 0; border: 0; }
  label, footer { display: flex; align-items: center; gap: 8px; }
  footer { justify-content: flex-end; }
  p { margin: 0; }
</style>
