<script lang="ts">
  import { t } from '../../shared/translate.js';
  import type { ProjectFiles, VisualWorkspaceHost } from './host';

  let { files, host, folder, close }: { files: ProjectFiles; host: VisualWorkspaceHost; folder: string; close: () => void } = $props();
  let name = $state('');
  let pending = $state(false);
  let error = $state('');

  async function create(event: SubmitEvent) {
    event.preventDefault();
    const title = name.trim().replace(/\.canvas$/iu, '');
    if (!title || /[\\/]/u.test(title)) { error = t('Enter a Canvas filename.'); return; }
    if (pending) return;
    pending = true;
    error = '';
    try {
      const content = JSON.stringify({ nodes: [], edges: [] }, null, 2) + '\n';
      const path = await files.importFile(folder, new File([content], `${title}.canvas`, { type: 'application/json' }));
      if (await host.openFile(path)) close();
      else error = `Created ${path}. Open it from the file tree.`;
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { pending = false; }
  }
</script>

<form onsubmit={create}>
  <label>{t('Canvas name')} <input required maxlength="100" type="text" bind:value={name} /></label>
  <small>{t('Location ·')} {folder || 'Project root'}</small>
  {#if error}<p role="alert">{error}</p>{/if}
  <div class="actions">
    <button type="button" class="secondary" disabled={pending} onclick={close}>{t('Cancel')}</button>
    <button type="submit" disabled={pending || !name.trim()}>{t('Create canvas')}</button>
  </div>
</form>

<style>
  form, label { display: grid; gap: 8px; }
  form { padding: 12px; }
  small { color: var(--muted); }
  .actions { display: flex; justify-content: end; gap: 8px; }
</style>
