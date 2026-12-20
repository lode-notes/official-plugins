<script lang="ts">
  import type { PandocSession } from './session.svelte';
  import { acceptsReference, errorMessage } from './session.svelte';

  let { session, path }: { session: PandocSession; path: string } = $props();
  const formatId = $props.id();
  let error = $state('');
  let warning = $state('');
  let status = $state('');
  const formats = $derived(session.info?.formats ?? []);
  const format = $derived(formats.find((format) => format.writer === session.writer) ?? formats[0]);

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
      const result = await session.export(path, selected, { ...session.options });
      if (result) {
        status = selected.label + ' exported';
        warning = result.warning;
      }
    } catch (failure) { error = errorMessage(failure); }
  }
</script>

<fieldset class="pandoc-export" disabled={session.busy}>
  <legend>More formats with Pandoc</legend>
  <p class="muted" role="status">{session.checking ? 'Checking for Pandoc…' : session.info?.version ?? 'Install Pandoc to export to Word, EPUB, PowerPoint, and more.'}</p>
  {#if session.error || error}<p class="modal-error" role="alert">{error || session.error}</p>{/if}
  <div class="recovery-actions">
    {#if !formats.length}<button class="secondary" onclick={getPandoc}>Get Pandoc</button>{/if}
    <button class="secondary" disabled={session.checking} onclick={() => session.check(true)}>Locate Pandoc…</button>
    {#if !formats.length}<button class="secondary" disabled={session.checking} onclick={() => session.check()}>Check again</button>{/if}
  </div>
  {#if format}
    <label for={formatId}>Format</label>
    <select id={formatId} value={format.writer} disabled={session.checking} onchange={(event) => session.selectWriter(event.currentTarget.value)}>
      {#each formats as item (item.writer)}
        <option value={item.writer}>{item.label} (.{item.extension})</option>
      {/each}
    </select>
    {#if format.writer === 'pptx'}<p class="muted">To start a new slide, add a blank line, then <code>---</code> on its own line.</p>{/if}
    {#if acceptsReference(format.writer)}
      <label><input type="checkbox" checked={session.options.reference}
        onchange={(event) => session.setOption('reference', event.currentTarget.checked)} /> Choose a reference document for styles and layout</label>
    {/if}
    {#if format.templateExtension}
      <label><input type="checkbox" checked={session.options.template}
        onchange={(event) => session.setOption('template', event.currentTarget.checked)} /> Choose a custom template (.{format.templateExtension})</label>
    {/if}
    {#if format.tableOfContents}
      <label><input type="checkbox" checked={session.options.tableOfContents}
        onchange={(event) => session.setOption('tableOfContents', event.currentTarget.checked)} /> Add a table of contents</label>
    {/if}
    {#if format.writer !== 'pptx'}
      <label><input type="checkbox" checked={session.options.citations}
        onchange={(event) => session.setOption('citations', event.currentTarget.checked)} /> Format citations from a bibliography</label>
      {#if session.options.citations}<p class="muted">Uses the note’s Markdown source. Lode embeds and project images are skipped.</p>{/if}
    {/if}
    <button class="secondary" disabled={session.checking} onclick={save}>Export with Pandoc</button>
  {:else if session.info && !session.checking}
    <p class="muted">Pandoc reported no export formats.</p>
  {/if}
  {#if status}<p class="muted" role="status">{status}</p>{/if}
  {#if warning}<details class="pandoc-warning"><summary>Pandoc reported warnings</summary><p>{warning}</p></details>{/if}
</fieldset>

<style>
  .pandoc-export { display: grid; min-width: 0; margin: 4px 0 0; padding: 10px; gap: 8px; border: 1px solid var(--line); border-radius: 7px; }
  .pandoc-export legend { padding: 0 4px; }
  .pandoc-export select { display: block; width: 100%; }
  .pandoc-warning p { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
