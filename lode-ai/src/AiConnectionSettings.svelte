<script lang="ts">
  import { translate } from './i18n';
  import { onDestroy } from 'svelte';
  import { aiHostConnection, aiProvider, aiProviders, aiRequestConnection, customAiUrl, loadAiConnection, loadInlineReview, ollamaEndpoint, saveAiConnection, saveInlineReview,
    loadStartWithoutContext, saveStartWithoutContext,
    type AiConnection, type AiProvider } from './ai-connection';

  import type { AiConnectionHost } from './host';

  let { host, disabled = false, setup = false, guided = false, onchange }: {
    host: AiConnectionHost;
    disabled?: boolean;
    setup?: boolean;
    guided?: boolean;
    onchange?: (connection: AiConnection, ready: boolean, busy: boolean, canLoadModels: boolean) => void;
  } = $props();

  const t = (message: string) => translate(host, message);

  let connection = $state(loadAiConnection());
  let inlineReview = $state(loadInlineReview());
  let reviewError = $state('');
  let startWithoutContext = $state(loadStartWithoutContext());
  let contextError = $state('');
  let key = $state('');
  let hasKey = $state(false);
  let keyBusy = $state(false);
  let showKey = $state(false);
  let checkedSlot = $state<string>();
  let keyError = $state('');
  let error = $state('');
  let status = $state('');
  let request = $state.raw<AbortController>();
  let progress = $state('');
  let models = $state<string[]>([]);
  let alive = true;
  let keyAttempt = 0;
  let showPull = $state(false);
  let link = $state('');
  const provider = $derived(connection.provider);
  const target = $derived(aiHostConnection(connection));
  const endpointRequired = $derived(provider === 'local' || provider === 'custom');
  const endpointValid = $derived(provider === 'custom' ? !!customAiUrl(connection.endpoint) :
    provider === 'local' ? !!connection.endpoint.trim() : true);
  const keyRequired = $derived(provider !== 'local' && provider !== 'custom');
  const keyEndpoint = $derived(target.provider === 'custom' ? target.endpoint : null);
  const slot = $derived(keyEndpoint === null ? provider : `${provider}:${keyEndpoint}`);
  const canLoadModels = $derived(endpointValid && checkedSlot === slot && !keyBusy && (!keyRequired || hasKey));
  const ready = $derived(!!connection.model.trim() && canLoadModels);
  const busy = $derived(!!request || keyBusy || (endpointValid && checkedSlot !== slot && !keyError));
  const describe = (err: unknown) => err instanceof Error ? err.message : String(err);

  $effect(() => {
    const activeSlot = slot;
    // Track the endpoint validity only for custom credentials.
    if (provider !== 'custom' || endpointValid) {
      const timer = setTimeout(() => {
        if (checkedSlot !== activeSlot) void updateKey('status');
      }, 250);
      return () => clearTimeout(timer);
    }
  });

  $effect(() => {
    onchange?.({ provider, model: connection.model, endpoint: connection.endpoint }, ready, busy, canLoadModels);
  });

  function remember() {
    if (provider === 'custom' && connection.endpoint.trim() && !endpointValid) return;
    try { saveAiConnection(connection); }
    catch { error = t('Could not save the connection settings in this app profile.'); }
  }

  function chooseReview(event: Event & { currentTarget: HTMLSelectElement }) {
    const enabled = event.currentTarget.value === 'inline';
    try {
      saveInlineReview(enabled);
      inlineReview = enabled;
      reviewError = '';
    } catch {
      event.currentTarget.value = inlineReview ? 'inline' : 'side-by-side';
      reviewError = 'Could not save the review setting in this app profile.';
    }
  }

  function chooseContext(event: Event & { currentTarget: HTMLInputElement }) {
    const enabled = event.currentTarget.checked;
    try {
      saveStartWithoutContext(enabled);
      startWithoutContext = enabled;
      contextError = '';
    } catch {
      event.currentTarget.checked = startWithoutContext;
      contextError = 'Could not save the chat context setting in this app profile.';
    }
  }

  async function updateKey(action: 'status' | 'save' | 'remove') {
    const attempt = ++keyAttempt;
    const current = slot;
    keyBusy = true;
    keyError = '';
    if (action !== 'status') status = '';
    try {
      const value = await host.key(target.provider, keyEndpoint, action, action === 'save' ? key : undefined);
      if (alive && attempt === keyAttempt && current === slot) {
        hasKey = value;
        checkedSlot = current;
        if (action !== 'status') {
          models = [];
          key = '';
          showKey = false;
        }
      }
    } catch (err) {
      if (alive && attempt === keyAttempt && current === slot) {
        checkedSlot = undefined;
        keyError = describe(err);
      }
    } finally {
      if (alive && attempt === keyAttempt && current === slot) keyBusy = false;
    }
  }

  function chooseProvider(event: Event) {
    keyAttempt++;
    connection = loadAiConnection((event.currentTarget as HTMLSelectElement).value as AiProvider);
    checkedSlot = undefined;
    keyBusy = false;
    hasKey = false;
    models = [];
    showKey = false;
    showPull = false;
    key = '';
    keyError = '';
    error = '';
    status = '';
    remember();
  }

  function editEndpoint(event: Event) {
    const endpoint = (event.currentTarget as HTMLInputElement).value;
    if (endpoint.trim() !== connection.endpoint.trim()) {
      models = [];
      error = '';
      if (provider === 'custom') {
        keyAttempt++;
        checkedSlot = undefined;
        keyBusy = false;
        hasKey = false;
        key = '';
        keyError = '';
      }
    }
    connection.endpoint = endpoint;
    status = '';
  }

  function selectModel(model: string) {
    connection.model = model;
    status = '';
    remember();
  }

  export function pickModel(model: string) {
    saveAiConnection({ ...connection, model });
    connection.model = model;
    status = '';
  }

  async function run(action: 'models' | 'test' | 'import' | 'pull') {
    status = '';
    error = '';
    if (request || disabled) return;
    if (action === 'models' && !canLoadModels) return;
    if (action === 'test' && !ready) return;
    if ((action === 'import' || action === 'pull') && (!endpointValid || provider !== 'local')) return;
    const current = request = new AbortController();
    progress = {
      models: 'Loading models…',
      test: 'Testing connection…',
      import: 'Importing model into Ollama…',
      pull: 'Downloading model with Ollama…',
    }[action];
    if (action !== 'models') remember();
    try {
      if (action === 'models') {
        models = [];
        const available = await host.listModels(target.provider, target.endpoint, current.signal);
        if (alive && request === current) {
          models = available;
          if (!available.length) status = t('The provider returned no available models.');
          else if (available.length === 1 && !connection.model.trim()) selectModel(available[0]);
        }
      } else if (action === 'test') {
        await host.ask({ ...aiRequestConnection(connection), question: 'Reply with OK.', sources: [] }, current.signal);
        if (alive && request === current) status = t('Connection works.');
      } else {
        const model = await host.model(connection.endpoint,
          action === 'import' ? { kind: 'import' } : { kind: 'pull', link: link.trim() }, current.signal);
        if (alive && request === current && model) {
          models = [];
          selectModel(model);
          showPull = false;
          link = '';
          status = t('Model is ready in Ollama.');
        }
      }
    } catch (err) {
      if (alive && request === current) error = describe(err);
    } finally {
      if (alive && request === current) request = undefined;
    }
  }

  function cancel() {
    request?.abort();
  }

  onDestroy(() => { alive = false; cancel(); });
</script>

<fieldset class="connection" disabled={disabled || !!request}>
  <legend>{guided ? 'Connect an AI service' : 'Model connection'}</legend>
  <label>{guided ? 'AI service' : 'Provider'}
    <select value={provider} onchange={chooseProvider}>
      {#each aiProviders as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
    </select>
  </label>
  {#if guided && keyRequired && !hasKey}
    <p class="muted">{t('Sign in to')} {aiProvider(provider).label} {t('and create an API key in your account’s developer settings. Paste it here and save it.')}</p>
  {/if}
  {#if (keyRequired && !hasKey) || showKey}
    <label>{hasKey ? 'Replacement API key or token' : 'API key or token'}
      <input type="password" bind:value={key} maxlength="2048" autocomplete="off" spellcheck="false" disabled={!endpointValid} />
    </label>
    <p class="muted">{t('Windows uses Credential Manager. On macOS and Linux, keys last for the app session.')}</p>
    <div class="actions">
      <button class="secondary" type="button" disabled={keyBusy || !endpointValid || !key.trim()} onclick={() => updateKey('save')}>{t('Save key')}</button>
      {#if hasKey}<button class="secondary" type="button" disabled={keyBusy} onclick={() => updateKey('remove')}>{t('Remove key')}</button>{/if}
    </div>
  {:else}
    <div class="actions">
      <button class="secondary" type="button" disabled={!endpointValid || keyBusy} onclick={() => { showKey = true; key = ''; }}>
        {hasKey ? 'Manage saved key' : 'Add optional token'}
      </button>
    </div>
  {/if}
  {#if guided && provider === 'local'}
    <details>
      <summary>{t('Advanced server settings')}</summary>
      {@render endpointSettings()}
    </details>
  {:else if !guided || provider === 'custom'}
    {@render endpointSettings()}
  {/if}
  {#if guided && provider !== 'local' && provider !== 'custom' && aiProvider(provider).model}
    <details>
      <summary>{t('Advanced model settings')}</summary>
      {@render modelSettings()}
    </details>
  {:else}
    {@render modelSettings()}
  {/if}
  {#if keyError}<p class="modal-error" role="alert">{keyError}</p>{/if}

  {#if setup && provider === 'local' && !host.mobile}
    <div class="actions">
      <button class="secondary" type="button" disabled={!endpointValid} onclick={() => run('import')}>{t('Import GGUF file…')}</button>
      <button class="secondary" type="button" disabled={!endpointValid} onclick={() => { showPull = !showPull; }}>{t('Use a Hugging Face link')}</button>
    </div>
    {#if showPull}
      <label>{t('Hugging Face GGUF repository URL')}
        <input type="url" bind:value={link} maxlength="200" placeholder="https://huggingface.co/owner/model-GGUF" />
      </label>
      <button class="secondary" type="button" disabled={!link.trim() || !endpointValid} onclick={() => run('pull')}>{t('Download with Ollama')}</button>
    {/if}
    <p class="muted">{t('Ollama must be running to import a single-file GGUF or download a Hugging Face GGUF model.')}</p>
  {/if}
  {#if setup || guided}
    <div class="actions">
      <button class="primary" type="button" disabled={!ready} onclick={() => run('test')}>{t('Test connection')}</button>
    </div>
    <p class="muted">{t('The test sends a short prompt without project notes.')}</p>
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
</fieldset>
{#if setup}
  <fieldset class="connection">
    <legend>{t('AI writing')}</legend>
    <label class="toggle">
      <input type="checkbox" checked={startWithoutContext} onchange={chooseContext} />
      {t('Start Ask AI without note context')}
    </label>
    <p class="muted">{t('You can still add context in chat. Commands that explicitly ask about a selection, note, or project keep their requested context.')}</p>
    {#if contextError}<p class="modal-error" role="alert">{contextError}</p>{/if}
    {#if !host.mobile}
    <label>{t('Replacement review')}
      <select value={inlineReview ? 'inline' : 'side-by-side'} onchange={chooseReview}>
        <option value="side-by-side">{t('Side by side')}</option>
        <option value="inline">{t('Inline in editor')}</option>
      </select>
    </label>
    <p class="muted">{t('Inline review shows proposed edits on the original selection in compatible versions of Lode.')}</p>
    {#if reviewError}<p class="modal-error" role="alert">{reviewError}</p>{/if}
    {/if}
  </fieldset>
{/if}
{#if setup && host.openMcp}
  <fieldset class="palette-group">
    <legend>{t('External tools')}</legend>
    <button class="secondary" type="button" onclick={host.openMcp}>{t('Local MCP sharing')}</button>
  </fieldset>
{/if}
{#if request}
  <div class="actions"><p role="status">{progress}</p><button class="secondary" type="button" onclick={cancel}>{t('Cancel')}</button></div>
{/if}

{#snippet endpointSettings()}
  {#if endpointRequired}
    <label>{provider === 'local' ? 'Server URL' : 'API URL'}
      <input value={connection.endpoint} oninput={editEndpoint} onchange={remember} type="url" spellcheck="false"
        maxlength={provider === 'local' ? 300 : 1024} placeholder={provider === 'local' ? ollamaEndpoint : 'https://openrouter.ai/api/v1'} />
    </label>
    {#if provider === 'custom'}
      <p class="muted">{t('Enter the HTTPS base URL or full Chat Completions URL for an OpenAI-compatible API.')}</p>
    {/if}
  {:else if target.endpoint}
    <p class="muted">{target.endpoint}</p>
  {/if}
{/snippet}

{#snippet modelSettings()}
  <label>{provider === 'hugging-face' ? 'Model ID or Hugging Face link' : 'Model ID'}
    <input value={connection.model} maxlength="200" spellcheck="false"
      oninput={(event) => { connection.model = event.currentTarget.value; status = ''; }} onchange={remember}
      placeholder={provider === 'hugging-face' ? 'https://huggingface.co/owner/model' : aiProvider(provider).model || 'Exact model ID'} />
  </label>
  <div class="actions">
    <button class="secondary" type="button" disabled={!canLoadModels} onclick={() => run('models')}>
      {models.length ? 'Refresh models' : 'Load models'}
    </button>
  </div>
  {#if models.length}
    <label>{t('Available models')}
      <select value={models.includes(connection.model) ? connection.model : ''}
        onchange={(event) => selectModel(event.currentTarget.value)}>
        <option value="" disabled>{t('Choose a model')}</option>
        {#each models as model (model)}<option value={model}>{model}</option>{/each}
      </select>
    </label>
  {/if}
  {#if provider === 'hugging-face'}
    <p class="muted">{t('Choose a Hub model with chat inference available and use a token with Inference Providers access.')}</p>
  {:else if provider === 'local'}
    <p class="muted">{t('Start Ollama, LM Studio, or another local OpenAI-compatible server.')}</p>
  {/if}

{/snippet}

<style>
  .connection { display: grid; min-width: 0; gap: .55rem; border: 1px solid var(--line); border-radius: .45rem; }
  legend { font-weight: 600; }
  details[open] > summary { margin-bottom: .55rem; }
  label { display: grid; gap: .2rem; min-width: 0; }
  input, select { min-width: 0; width: 100%; }
  .toggle { display: flex; align-items: center; }
  .toggle input { width: auto; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; }
  p { margin: 0; }
</style>
