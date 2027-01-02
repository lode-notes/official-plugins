<script lang="ts">
  import { t } from './translate.js';
  import type { PluginPdfProgress } from '../../shared/project-host';

  let { progress }: { progress: PluginPdfProgress } = $props();
</script>

<label class="pdf-progress">
  {#if progress.phase === 'ocr-setup' || progress.phase === 'ocr'}
    <span>{progress.phase === 'ocr-setup'
      ? t('Preparing OCR for page {page} of {total}…', { page: progress.page, total: progress.total })
      : t('Recognizing text on page {page} of {total}…', { page: progress.page, total: progress.total })}</span>
    <progress value={progress.page - 1} max={progress.total}></progress>
  {:else if progress.phase === 'extract'}
    <span>{t('Extracting PDF text:')} {progress.completed} {t('of')} {progress.total} {t('pages')}</span>
    <progress value={progress.completed} max={progress.total}></progress>
  {:else if progress.phase === 'read' && progress.total > 0}
    <span>{t('Reading PDF…')}</span>
    <progress value={progress.loaded} max={progress.total}></progress>
  {:else if progress.phase === 'setup'}
    <span>{t('Preparing the PDF engine…')}</span>
    <progress></progress>
  {:else}
    <span>{t('Opening PDF…')}</span>
    <progress></progress>
  {/if}
</label>
