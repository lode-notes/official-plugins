<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { aiHostConnection, type AiConnection } from './ai-connection';
  import type { AiConnectionHost } from './host';

  let { host, connection, disabled, onpick }: {
    host: AiConnectionHost;
    connection: AiConnection;
    disabled: boolean;
    onpick: (model: string) => void;
  } = $props();

  const id = $props.id();
  const t = (message: string, values: Record<string, string> = {}) =>
    host.t?.(message, values) ?? message.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
  let open = $state(false);
  let query = $state('');
  let models = $state.raw<string[]>([]);
  let request = $state.raw<AbortController>();
  let loadFailed = $state(false);
  let saveFailed = $state(false);
  let trigger: HTMLButtonElement;
  let search = $state<HTMLInputElement>();
  const currentModel = $derived(connection.model.trim());
  const matching = $derived(models.filter((model) => model.toLowerCase().includes(query.trim().toLowerCase())));

  function cancelLoad() {
    request?.abort();
    request = undefined;
  }

  async function load() {
    const current = request = new AbortController();
    const { provider, endpoint } = aiHostConnection(connection);
    models = [];
    loadFailed = false;
    try {
      const available = await host.listModels(provider, endpoint, current.signal);
      if (request === current) models = [...new Set(available)];
    } catch {
      if (request === current) loadFailed = true;
    } finally {
      if (request === current) request = undefined;
    }
  }

  function close() {
    open = false;
    cancelLoad();
    trigger.focus();
  }

  async function toggle() {
    if (open) {
      close();
      return;
    }
    query = '';
    saveFailed = false;
    open = true;
    void load();
    await tick();
    search?.focus();
  }

  function pick(model: string) {
    if (disabled) return;
    try {
      onpick(model);
      close();
    } catch {
      saveFailed = true;
    }
  }

  onDestroy(cancelLoad);
</script>

<div class="model-picker">
  <button class="secondary trigger" type="button" bind:this={trigger} {disabled}
    aria-expanded={open} aria-controls={open ? id : undefined} onclick={toggle}>
    {currentModel ? t('Model: {model}', { model: currentModel }) : t('Choose a model')}
  </button>
  {#if open}
    <fieldset {id} {disabled}>
      <legend>{t('Choose a model')}</legend>
      <input type="search" bind:this={search} bind:value={query} spellcheck="false"
        aria-label={t('Search models')} placeholder={t('Search models')}
        onkeydown={(event) => {
          if (event.key === 'Enter' && !event.isComposing && matching.length === 1) {
            event.preventDefault();
            pick(matching[0]);
          }
        }} />
      {#if request}
        <p role="status">{t('Loading models…')}</p>
      {:else if loadFailed}
        <p class="modal-error" role="alert">{t('Could not load models. Check the connection and try again.')}</p>
      {:else if !models.length}
        <p role="status">{t('The provider returned no available models.')}</p>
      {:else if !matching.length}
        <p role="status">{t('No matching models.')}</p>
      {:else}
        <div class="models">
          {#each matching as model (model)}
            <button class="secondary" type="button" aria-pressed={model === currentModel} onclick={() => pick(model)}>{model}</button>
          {/each}
        </div>
      {/if}
      {#if saveFailed}<p class="modal-error" role="alert">{t('Could not save the connection settings in this app profile.')}</p>{/if}
      <div class="actions">
        <button class="secondary" type="button" disabled={!!request} onclick={load}>{t('Refresh models')}</button>
        <button class="secondary" type="button" onclick={close}>{t('Close')}</button>
      </div>
    </fieldset>
  {/if}
</div>

<style>
  .model-picker { min-width: 0; }
  .model-picker:has(fieldset) { flex-basis: 100%; }
  .trigger { max-width: 100%; overflow-wrap: anywhere; }
  fieldset { display: grid; gap: .45rem; min-width: 0; border: 1px solid var(--line); border-radius: .45rem; }
  input { width: 100%; min-width: 0; }
  .models { display: grid; gap: .2rem; max-height: 10rem; overflow: auto; }
  .models button { min-width: 0; text-align: start; overflow-wrap: anywhere; }
  .models button[aria-pressed="true"] { font-weight: 600; }
  .actions { display: flex; flex-wrap: wrap; gap: .45rem; }
  p { margin: 0; }
</style>
