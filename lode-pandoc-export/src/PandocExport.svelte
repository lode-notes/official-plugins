<script lang="ts">
  import { t } from '../../shared/translate.js';
  import type { PandocSession } from './session.svelte';
  import { acceptsReference, errorMessage } from './session.svelte';

  let { session, path }: { session: PandocSession; path?: string } = $props();
  const formatId = $props.id();
  let error = $state('');
  let warning = $state('');
  let status = $state('');
  let ebookWriter = $state('gfm');
  const ebook = $derived(path === undefined);
  const formats = $derived(session.info?.formats ?? []);
  const readers = $derived(session.info?.ebookReaders ?? []);
  const format = $derived(formats.find((format) => format.writer === (ebook ? ebookWriter : session.writer)) ?? formats[0]);

  function selectWriter(writer: string) {
    if (ebook) ebookWriter = writer;
    else session.selectWriter(writer);
  }

  async function getPandoc() {
    error = '';
    try { await session.getPandoc(); }
    catch (failure) { error = errorMessage(failure); }
  }

  async function save() {
    if (!format) return;
    const selected = format;
    error = warning = status = '';
    try {
      const result = path === undefined
        ? await session.convertEbook(selected)
        : await session.export(path, selected, { ...session.options });
      if (result) {
        status = ebook ? 'Ebook converted to ' + selected.label : selected.label + ' exported';
        warning = result.warning;
      }
    } catch (failure) { error = errorMessage(failure); }
  }
</script>

<fieldset class="pandoc-export" disabled={session.busy}>
  <legend>{ebook ? 'Ebook conversion' : 'More formats with Pandoc'}</legend>
  <p class="muted" role="status">{session.checking ? 'Checking for Pandoc…' : session.info?.version ?? (ebook ? 'Install Pandoc to convert ebooks.' : 'Install Pandoc to export to Word, EPUB, PowerPoint, and more.')}</p>
  {#if session.error || error}<p class="modal-error" role="alert">{error || session.error}</p>{/if}
  <div class="recovery-actions">
    {#if !formats.length}<button class="secondary" onclick={getPandoc}>{t('Get Pandoc')}</button>{/if}
    <button class="secondary" disabled={session.checking} onclick={() => session.check(true)}>{t('Locate Pandoc…')}</button>
    {#if !formats.length}<button class="secondary" disabled={session.checking} onclick={() => session.check()}>{t('Check again')}</button>{/if}
  </div>
  {#if ebook && session.info && !session.info.ebookConversion}
    <p class="muted">{t('Update Lode to convert ebook files.')}</p>
  {:else if ebook && session.info && !readers.length}
    <p class="muted">{t('This Pandoc installation does not report any supported ebook input formats.')}</p>
  {:else if format}
    {#if ebook}
      <p class="muted">{t('Choose an output format, then select a DRM-free ebook (')}{readers.map((reader) => '.' + reader).join(', ')}{t(') and where to save the result.')}</p>
    {/if}
    <label for={formatId}>{t('Format')}</label>
    <select id={formatId} value={format.writer} disabled={session.checking} onchange={(event) => selectWriter(event.currentTarget.value)}>
      {#each formats as item (item.writer)}
        <option value={item.writer}>{item.label} (.{item.extension})</option>
      {/each}
    </select>
    {#if !ebook && format.writer === 'pptx'}<p class="muted">{t('To start a new slide, add a blank line, then')} <code>---</code> {t('on its own line.')}</p>{/if}
    {#if !ebook && acceptsReference(format.writer)}
      <label><input type="checkbox" checked={session.options.reference}
        onchange={(event) => session.setOption('reference', event.currentTarget.checked)} /> {t('Choose a reference document for styles and layout')}</label>
    {/if}
    {#if !ebook && format.templateExtension}
      <label><input type="checkbox" checked={session.options.template}
        onchange={(event) => session.setOption('template', event.currentTarget.checked)} /> {t('Choose a custom template (.')}{format.templateExtension})</label>
    {/if}
    {#if !ebook && format.tableOfContents}
      <label><input type="checkbox" checked={session.options.tableOfContents}
        onchange={(event) => session.setOption('tableOfContents', event.currentTarget.checked)} /> {t('Add a table of contents')}</label>
    {/if}
    {#if !ebook && format.writer !== 'pptx'}
      <label><input type="checkbox" checked={session.options.citations}
        onchange={(event) => session.setOption('citations', event.currentTarget.checked)} /> {t('Format citations from a bibliography')}</label>
      {#if session.options.citations}<p class="muted">{t('Uses the note’s Markdown source. Lode embeds and project images are skipped.')}</p>{/if}
    {/if}
    <button class="secondary" disabled={session.checking} onclick={save}>{ebook ? 'Choose ebook…' : 'Export with Pandoc'}</button>
  {:else if session.info && !session.checking}
    <p class="muted">{t('Pandoc reported no export formats.')}</p>
  {/if}
  {#if status}<p class="muted" role="status">{status}</p>{/if}
  {#if warning}<details class="pandoc-warning"><summary>{t('Pandoc reported warnings')}</summary><p>{warning}</p></details>{/if}
</fieldset>

<style>
  .pandoc-export { display: grid; min-width: 0; margin: 4px 0 0; padding: 10px; gap: 8px; border: 1px solid var(--line); border-radius: 7px; }
  .pandoc-export legend { padding: 0 4px; }
  .pandoc-export select { display: block; width: 100%; }
  .pandoc-warning p { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
