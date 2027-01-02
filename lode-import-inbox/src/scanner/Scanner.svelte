<script lang="ts">
  import { t } from '../translate.js';
  import { onDestroy } from 'svelte';
  import type { PluginDocumentConversion } from '../../../shared/project-host';
  import { contactFields, readCard, type Contact } from './contact';
  import { fullPage, moveCorner } from './geometry';
  import { filters, renderScan, thumbnail, type CleanupFilter, type ScanPage } from './image';

  let { mobile, filter, limit, language, conversion, signal, save, hasSavedFile, close }: {
    mobile: boolean;
    filter: CleanupFilter;
    limit: number;
    language: string;
    conversion: PluginDocumentConversion;
    signal: AbortSignal;
    save(pages: readonly ScanPage[], contact: Contact | undefined): Promise<void>;
    hasSavedFile(): boolean;
    close(): void;
  } = $props();

  const maxPages = 16;
  const mib = 1024 * 1024;
  const filterLabels = { Color: t('Color'), Grayscale: t('Grayscale'), 'High contrast': t('High contrast') };
  const labels = {
    name: t('Full name'), company: t('Company'), role: t('Job title'), email: t('Email'),
    phone: t('Phone'), website: t('Website'), address: t('Address'),
  } as const;

  let pages = $state.raw<ScanPage[]>([]);
  let selected = $state(0);
  let page = $derived(pages[selected]);
  let camera = $state<HTMLInputElement>();
  let picker = $state<HTMLInputElement>();
  let crop = $state<HTMLDivElement>();
  let preview = $state('');
  let busy = $state('');
  let error = $state('');
  let saving = $state(false);
  let cardMode = $state(false);
  let fields = $state(contactFields());
  let recognized = $state('');
  let ocrLanguage = $state('');

  function clearPreview() {
    if (preview) URL.revokeObjectURL(preview);
    preview = '';
  }

  onDestroy(() => {
    clearPreview();
    for (const item of pages) URL.revokeObjectURL(item.thumbnail);
  });

  async function run(message: string, operation: () => Promise<void>) {
    if (busy || signal.aborted) return;
    busy = message;
    error = '';
    try { await operation(); }
    catch (cause) { if (!signal.aborted) error = cause instanceof Error ? cause.message : String(cause); }
    finally { busy = ''; }
  }

  async function addPhotos(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    await run(t('Opening photos…'), async () => {
      const maximum = cardMode ? 1 : maxPages;
      if (pages.length + files.length > maximum) {
        throw new Error(cardMode ? t('Choose one photo for a business card.') : t('A scan can contain up to 16 pages.'));
      }
      if (files.some(({ size }) => size > 25 * mib)) throw new Error(t('Choose photos no larger than 25 MiB each.'));
      if (pages.reduce((sum, { photo }) => sum + photo.size, 0) + files.reduce((sum, file) => sum + file.size, 0) > 96 * mib) {
        throw new Error(t('Choose photos totaling no more than 96 MiB.'));
      }
      // Prepare the entire selection before adding it, so an unreadable file leaves the page order intact.
      const previews: Blob[] = [];
      for (const file of files) {
        previews.push(await thumbnail(file));
        signal.throwIfAborted();
      }
      clearPreview();
      selected = pages.length;
      pages = [...pages, ...files.map((photo, i) => ({
        photo, thumbnail: URL.createObjectURL(previews[i]), corners: fullPage(), filter, turns: 0,
      }))];
    });
  }

  function select(index: number) {
    clearPreview();
    selected = index;
  }

  function edit(patch: Partial<ScanPage>) {
    clearPreview();
    pages = pages.map((item, index) => index === selected ? { ...item, ...patch } : item);
  }

  function reorder(offset: number) {
    const next = [...pages];
    const target = selected + offset;
    [next[selected], next[target]] = [next[target], next[selected]];
    pages = next;
    select(target);
  }

  function removePage() {
    URL.revokeObjectURL(page.thumbnail);
    pages = pages.filter((_, index) => index !== selected);
    select(Math.max(0, Math.min(selected, pages.length - 1)));
    if (!pages.length) {
      fields = contactFields();
      recognized = '';
    }
  }

  function dragCorner(index: number, event: PointerEvent) {
    if (!crop) return;
    const handle = event.currentTarget as HTMLButtonElement;
    if (event.type === 'pointerdown') {
      if (event.button !== 0) return;
      handle.setPointerCapture(event.pointerId);
    } else if (!handle.hasPointerCapture(event.pointerId)) return;
    const bounds = crop.getBoundingClientRect();
    edit({ corners: moveCorner(page.corners, index, {
      x: (event.clientX - bounds.left) / bounds.width,
      y: (event.clientY - bounds.top) / bounds.height,
    }) });
  }

  function nudgeCorner(index: number, event: KeyboardEvent) {
    const deltas: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    const step = event.shiftKey ? .05 : .01;
    const { x, y } = page.corners[index];
    edit({ corners: moveCorner(page.corners, index, { x: x + delta[0] * step, y: y + delta[1] * step }) });
  }

  function showPreview() {
    return run(t('Preparing preview…'), async () => {
      const { image } = await renderScan(page, 800);
      signal.throwIfAborted();
      clearPreview();
      preview = URL.createObjectURL(image);
    });
  }

  function readText() {
    return run(t('Recognizing business card…'), async () => {
      const { image } = await renderScan(page, limit);
      const { text } = await conversion.image(new Uint8Array(await image.arrayBuffer()), ocrLanguage || language, signal);
      signal.throwIfAborted();
      if (!text.trim()) throw new Error(t('No text was found. Adjust the crop or enter contact details by hand.'));
      recognized = text;
      const inferred = readCard(text);
      for (const key of Object.keys(inferred) as (keyof Contact)[]) {
        if (!fields[key].trim()) fields[key] = inferred[key];
      }
    });
  }

  function finish() {
    return run(t('Saving scan…'), async () => {
      if (cardMode && !Object.values(fields).some((value) => value.trim())) {
        throw new Error(t('Enter at least one contact detail before saving.'));
      }
      try { await save(pages, cardMode ? { ...fields } : undefined); }
      finally { saving = hasSavedFile(); }
      signal.throwIfAborted();
      close();
    });
  }
</script>

<div class="scanner">
  <fieldset disabled={!!busy || saving}>
    <legend>{t('Capture type')}</legend>
    <label>
      <select aria-label={t('Capture type')} bind:value={cardMode} disabled={pages.length > 1}>
        <option value={false}>{t('Document, receipt, or whiteboard')}</option>
        <option value={true}>{t('Business card')}</option>
      </select>
    </label>
    <div class="scan-actions">
      {#if mobile}
        <input hidden type="file" accept="image/*" capture="environment" bind:this={camera} onchange={(event) => addPhotos(event.currentTarget)} />
        <button type="button" disabled={pages.length >= (cardMode ? 1 : maxPages)} onclick={() => camera?.click()}>{t('Take photo')}</button>
      {/if}
      <input hidden type="file" accept="image/*" multiple={!cardMode} bind:this={picker} onchange={(event) => addPhotos(event.currentTarget)} />
      <button type="button" disabled={pages.length >= (cardMode ? 1 : maxPages)} onclick={() => picker?.click()}>{t('Choose photos…')}</button>
    </div>

    {#if page}
      <div class="scan-actions">
        <label>{t('Page')}
          <select aria-label={t('Page')} value={selected} onchange={(event) => select(Number(event.currentTarget.value))}>
            {#each pages as item, index (item.thumbnail)}
              <option value={index}>{index + 1} / {pages.length}</option>
            {/each}
          </select>
        </label>
        <button type="button" disabled={selected === 0} onclick={() => reorder(-1)}>{t('Move earlier')}</button>
        <button type="button" disabled={selected === pages.length - 1} onclick={() => reorder(1)}>{t('Move later')}</button>
        <button type="button" onclick={removePage}>{t('Remove page')}</button>
      </div>

      {#if preview}
        <img class="scan-preview" src={preview} alt={t('Cleaned scan preview')} />
      {:else}
        <p>{t('Drag the four corners to the edges of the page, or adjust a focused corner with the arrow keys.')}</p>
        <div class="scan-crop" bind:this={crop}>
          <img class="scan-preview" src={page.thumbnail} alt={t('Original page')} draggable="false" />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polygon points={page.corners.map(({ x, y }) => `${x * 100},${y * 100}`).join(' ')} vector-effect="non-scaling-stroke" />
          </svg>
          {#each page.corners as point, index (index)}
            <button class="scan-corner" type="button" style:left={`${point.x * 100}%`} style:top={`${point.y * 100}%`}
              aria-label={t('Crop corner {number}', { number: index + 1 })} onpointerdown={(event) => dragCorner(index, event)}
              onpointermove={(event) => dragCorner(index, event)} onkeydown={(event) => nudgeCorner(index, event)}></button>
          {/each}
        </div>
      {/if}
      <div class="scan-actions">
        <label>{t('Cleanup')}
          <select aria-label={t('Cleanup')} value={page.filter} onchange={(event) => edit({ filter: event.currentTarget.value as CleanupFilter })}>
            {#each filters as option (option)}<option value={option}>{filterLabels[option]}</option>{/each}
          </select>
        </label>
        <button type="button" onclick={() => edit({ turns: (page.turns + 1) % 4 })}>{t('Rotate clockwise')}</button>
        <button type="button" onclick={() => edit({ corners: fullPage(), turns: 0 })}>{t('Reset crop and rotation')}</button>
        {#if preview}
          <button type="button" onclick={clearPreview}>{t('Adjust corners')}</button>
        {:else}
          <button type="button" onclick={showPreview}>{t('Preview cleaned page')}</button>
        {/if}
      </div>
    {/if}
  </fieldset>

  {#if page && cardMode}
    <fieldset disabled={!!busy || saving}>
      <legend>{t('Contact details')}</legend>
      <div class="scan-actions">
        <label>{t('Recognition language')}
          <select value={ocrLanguage || language} onchange={(event) => ocrLanguage = event.currentTarget.value}>
            {#each Object.entries(conversion.ocrLanguages) as [code, label] (code)}
              <option value={code}>{label}</option>
            {/each}
          </select>
        </label>
        <button type="button" onclick={readText}>{t('Recognize card text')}</button>
      </div>
      <p>{t('Check the suggested details before saving. First use may download OCR files; the photo stays on this device during recognition.')}</p>
      {#if recognized}
        <label>{t('Recognized text')}<textarea readonly rows={3} value={recognized}></textarea></label>
      {/if}
      <div class="scan-fields">
        {#each Object.entries(labels) as [key, label] (key)}
          <label>{label}<input type="text" maxlength={240} bind:value={fields[key as keyof Contact]} /></label>
        {/each}
      </div>
    </fieldset>
  {/if}

  {#if busy}<p role="status">{busy}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  <div class="scan-actions">
    <button type="button" disabled={!page || !!busy} onclick={finish}>
      {saving ? t('Retry save') : cardMode ? t('Create contact note') : t('Attach PDF to note')}
    </button>
  </div>
</div>

<style>
  .scanner, fieldset { display: grid; gap: .65rem; min-width: 0; }
  fieldset { margin: 0; border: 0; padding: 0; }
  .scan-actions { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
  .scan-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: .5rem; }
  .scan-fields input, textarea { width: 100%; min-width: 0; }
  .scan-crop { position: relative; justify-self: center; margin: .9rem; }
  .scan-preview { display: block; max-width: 100%; max-height: 42dvh; height: auto; margin-inline: auto; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  polygon { fill: none; stroke: #00cfc0; stroke-width: 2px; }
  button.scan-corner {
    position: absolute; transform: translate(-50%, -50%); width: 30px; height: 30px;
    min-width: 0; padding: 0; border-radius: 50%; border: 2px solid #fff;
    background: #007d77; touch-action: none;
  }
  .scanner p { margin: 0; }
</style>
