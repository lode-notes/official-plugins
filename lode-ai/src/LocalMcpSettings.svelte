<script lang="ts">
  import { t } from './i18n';
  import { onMount } from 'svelte';
  import type { McpRequest, McpStatus, McpView } from './host';
  import { mcpConfig, type McpConfigFormat } from './mcp-config';
  import { mcpWorkflows } from './mcp-workflows';

  declare const LODE_CLI_SCRIPT: string;
  let { view }: { view: McpView } = $props();

  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium' });
  let status = $state.raw<McpStatus>();
  let folders = $state.raw<string[]>([]);
  let folder = $state('.');
  let allowDrafts = $state(false);
  let allowEdits = $state(false);
  let allowAttachments = $state(false);
  let semanticSearch = $state(false);
  let semanticModel = $state('nomic-embed-text');
  let configFormat = $state<McpConfigFormat>('json');
  let busy = $state(false);
  let error = $state('');
  let refreshError = $state('');
  let diagnostic = $state('');
  let rememberedConfig = $state<{ url: string; token: string }>();
  let selectedEdits = $state<Record<string, number[]>>({});
  let mounted = false;
  let refreshing = false;
  let generation = 0;

  function update(next: McpStatus) {
    if (mounted) {
      const { clientToken, connectionTest, ...visibleStatus } = next;
      status = visibleStatus;
      if (!next.sharing) rememberedConfig = undefined;
      if (clientToken && next.sharing) rememberedConfig = { url: next.sharing.url, token: clientToken };
      if (connectionTest) diagnostic = connectionTest;
      folders = [...view.folders()].sort((a, b) => a.localeCompare(b));
      refreshError = '';
    }
  }

  async function refresh() {
    if (busy || refreshing) return;
    refreshing = true;
    const current = generation;
    try {
      const next = await view.send({ action: 'status' });
      if (mounted && current === generation) update(next);
    } catch (problem) {
      if (mounted && current === generation) refreshError = String(problem);
    } finally {
      refreshing = false;
    }
  }

  async function change(request: McpRequest
    | { action: 'saveDraft'; id: string } | { action: 'applyEdit'; id: string }
    | { action: 'saveDaily'; id: string } | { action: 'undoBatch'; id: string }
    | { action: 'applyBatch'; id: string; selected: number[] }) {
    busy = true;
    generation++;
    error = '';
    if (request.action === 'testConnection' || request.action === 'stop') diagnostic = '';
    if (request.action === 'revokeClient') rememberedConfig = undefined;
    try {
      if (request.action === 'applyEdit') {
        if (!view.applyEdit) throw new Error(t('Update Lode Desktop to apply edits.'));
        update(await view.applyEdit(request.id));
      } else if (request.action === 'saveDraft') {
        update(await view.saveDraft(request.id));
      } else if (request.action === 'applyBatch') {
        if (!view.applyBatch) throw new Error(t('Update Lode Desktop to apply batches.'));
        update(await view.applyBatch(request.id, request.selected));
        delete selectedEdits[request.id];
      } else if (request.action === 'undoBatch') {
        if (!view.undoBatch) throw new Error(t('Update Lode Desktop to undo batches.'));
        update(await view.undoBatch(request.id));
      } else if (request.action === 'saveDaily') {
        if (!view.saveDaily) throw new Error(t('Update Lode Desktop to create daily notes.'));
        update(await view.saveDaily(request.id));
      } else {
        update(await view.send(request));
      }
    } catch (problem) {
      if (mounted) error = String(problem);
    } finally {
      busy = false;
    }
  }

  async function copy(text: string) {
    error = '';
    try { await view.copy(text); }
    catch (problem) { error = String(problem); }
  }

  function diffText(text: string, markWhitespace: boolean) {
    return markWhitespace
      ? text.replaceAll(' ', '·').replaceAll('\t', '⇥').replaceAll('\r', '␍').replaceAll('\n', '␊\n')
      : text.replace(/\r\n?/g, '\n');
  }

  onMount(() => {
    mounted = true;
    void refresh();
    const timer = setInterval(refresh, 1500);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  });

  function downloadCli() {
    const url = URL.createObjectURL(new Blob([LODE_CLI_SCRIPT], { type: 'text/javascript' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lode-cli.mjs';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

{#snippet editDiff(edit: { oldText: string; newText: string; line: number; column: number })}
  {@const markWhitespace = edit.oldText.replace(/\s/g, '') === edit.newText.replace(/\s/g, '')}
  <p class="muted">{t('Line')} {edit.line}{t(', column')} {edit.column}</p>
  <pre class="diff" aria-label={t('Proposed text diff')}><span class="removed"><span aria-hidden="true">− </span><bdi>{diffText(edit.oldText, markWhitespace)}</bdi></span>{#if edit.newText}<span class="added"><span aria-hidden="true">+ </span><bdi>{diffText(edit.newText, markWhitespace)}</bdi></span>{/if}</pre>
{/snippet}

<div class="layout-settings">
  <fieldset class="palette-group">
    <legend>{t('Share project notes')}</legend>
    <p class="muted setting-description">
      {t('Allow desktop MCP clients to browse, search, and read saved Markdown in')} <strong>{view.name}</strong>{t('. Approve a new connection in Lode. Sharing ends when you switch projects, close this window, or quit Lode. Hiding Lode in the tray keeps sharing active.')}
    </p>
    {#if status?.sharing}
      {@const sharing = status.sharing}
      <p>{t('Sharing')} <strong>{sharing.folder || t('Entire project')}</strong> {t('on this computer.')}
        {sharing.allowEdits ? t('New note and edit proposals are allowed.')
          : sharing.allowDrafts ? t('New note proposals are allowed.') : t('Read-only access.')}</p>
      {#if sharing.semanticModel}<p class="muted">{t('Hybrid search uses local Ollama with')} <bdi>{sharing.semanticModel}</bdi>.</p>{/if}
      {#if sharing.allowAttachments}<p class="muted">{t('Approved clients can search PDF text in this folder.')}</p>{/if}
      <div class="layout-controls">
        <label>{t('Configuration format')}
          <select bind:value={configFormat}>
            <option value="json">{t('JSON (mcpServers)')}</option>
            <option value="vscode">{t('VS Code (mcp.json)')}</option>
            <option value="codex">{t('Codex (config.toml)')}</option>
            <option value="cli-text">{t('Command line (text output)')}</option>
            <option value="cli-json">{t('Command line (JSON output)')}</option>
          </select>
        </label>
        <label>{t('Streamable HTTP URL')}<input readonly value={sharing.url} /></label>
        <label>{t('Authorization header')}<input type="password" readonly value={`Bearer ${sharing.token}`} /></label>
      </div>
      <div class="recovery-actions">
        <button class="secondary" onclick={() => copy(mcpConfig(configFormat, sharing.url, sharing.token))}>{t('Copy client configuration')}</button>
        <button class="secondary" onclick={downloadCli}>{t('Download command-line script')}</button>
        <button class="secondary" onclick={() => copy(sharing.url)}>{t('Copy URL')}</button>
        <button class="secondary" onclick={() => copy(`Bearer ${sharing.token}`)}>{t('Copy authorization value')}</button>
        {#if status.rememberedClients}
          <button class="secondary" disabled={busy} onclick={() => change({ action: 'testConnection' })}>{t('Test connection')}</button>
        {/if}
        <button class="secondary" disabled={busy} onclick={() => change({ action: 'stop' })}>{t('Stop sharing')}</button>
      </div>
      <p class="muted setting-description">
        {t('Add the copied configuration to your client’s private settings, start its MCP server entry, and approve the prompt in Lode. Copy a fresh configuration after restarting sharing, or remember the approved client below.')}
      </p>
      {#if diagnostic}<p role="status">{diagnostic}</p>{/if}
      <details>
        <summary>{t('Troubleshoot a client connection')}</summary>
        <ul>
          <li>{t('If no approval prompt appears, check that the client uses Streamable HTTP, the current URL, and an Authorization header with the copied bearer token.')}</li>
          <li>{t('If approval expired, reconnect from the client and approve within 45 seconds.')}</li>
          <li>{t('If a remembered connection is refused, start sharing the same folder with the same proposal and PDF permissions. If access was revoked, copy a fresh configuration and approve it in Lode.')}</li>
        </ul>
      </details>
    {:else if status}
      <div class="layout-controls">
        <label>{t('Folder to share')}
          <select bind:value={folder} disabled={busy}>
            <option value=".">{t('Choose folder…')}</option>
            <option value="">{t('Entire project')}</option>
            {#each folders as path (path)}
              <option value={path}>{path}</option>
            {/each}
          </select>
        </label>
      </div>
      <label class="check-label"><input type="checkbox" bind:checked={allowDrafts} disabled={busy} /> {t('Allow draft proposals')}</label>
      {#if allowDrafts && status.rememberedClients}
        <label class="check-label"><input type="checkbox" bind:checked={allowEdits} disabled={busy} /> {t('Allow edits to existing notes')}</label>
      {/if}
      <p class="muted setting-description">{t('Review proposals in Lode before they’re saved.')}</p>
      {#if status.attachmentSearchAvailable}
        <label class="check-label"><input type="checkbox" bind:checked={allowAttachments} disabled={busy} /> {t('Include PDF attachments')}</label>
        <p class="muted setting-description">{t('Approved clients can search text from PDFs and open citations at the matching page.')}</p>
      {/if}
      {#if status.rememberedClients}
        <label class="check-label"><input type="checkbox" bind:checked={semanticSearch} disabled={busy} /> {t('Include local semantic search')}</label>
        {#if semanticSearch}
          <label>{t('Installed Ollama embedding model')} <input bind:value={semanticModel} maxlength="120" disabled={busy} /></label>
          <p class="muted setting-description">{t('Start Ollama on this computer and install the model first. Search sends passages from this share to local Ollama and can fall back to keywords.')}</p>
        {/if}
      {/if}
      <div class="recovery-actions">
        <button class="secondary" disabled={busy || folder === '.' || (semanticSearch && !semanticModel.trim())}
          onclick={() => change({ action: 'start', folder, allowDrafts, allowEdits: allowDrafts && allowEdits,
            allowAttachments: status?.attachmentSearchAvailable ? allowAttachments : undefined,
            semanticModel: semanticSearch ? semanticModel.trim() : undefined, workflows: mcpWorkflows })}>{t('Start sharing')}</button>
      </div>
    {:else if !refreshError}
      <p class="muted setting-description" role="status">{t('Checking sharing status…')}</p>
    {/if}
    {#if error || refreshError}<p role="alert">{error || refreshError}</p>{/if}
  </fieldset>

  {#if status?.sharing}
    {#if status.rememberedClients}
      <fieldset class="palette-group">
        <legend>{t('Workflows')}</legend>
        <p class="muted">{t('Choose a Lode workflow in your client’s MCP prompts menu, or ask your client to use the')} <code>get_workflow</code> {t('tool.')}</p>
        <ul>
          {#each mcpWorkflows as workflow (workflow.name)}<li>{workflow.title}</li>{/each}
        </ul>
      </fieldset>
    {/if}
    <fieldset class="palette-group">
      <legend>{t('Approved connections')}</legend>
      {#each status.sharing.clients as client (client.id)}
        <div class="client">
          <span><bdi>{client.name}</bdi>{#if client.ready === false} <span class="muted">{t('Finishing setup')}</span>{/if}</span>
          <div class="recovery-actions">
            {#if client.ready && !client.remembered && status.rememberedClients}
              <button class="secondary" disabled={busy} onclick={() => change({ action: 'rememberClient', id: client.id })}>{t('Remember')}</button>
            {/if}
            <button class="secondary" aria-label={t('Disconnect {name}', { name: client.name })} disabled={busy} onclick={() => change({ action: 'disconnect', id: client.id })}>{t('Disconnect')}</button>
          </div>
        </div>
      {:else}
        <p class="muted setting-description">{t('No approved clients are connected.')}</p>
      {/each}
      {#if rememberedConfig}
        {@const config = rememberedConfig}
        <p role="status">{t('Replace the Lode entry in this client’s private settings with its remembered configuration, then reconnect.')}</p>
        <button class="secondary" onclick={() => copy(mcpConfig(configFormat, config.url, config.token))}>{t('Copy remembered configuration')}</button>
      {/if}
    </fieldset>
    {#if status.sharing.allowDrafts}
      <fieldset class="palette-group">
        <legend>{t('Draft proposals')}</legend>
        {#each status.sharing.drafts as draft (draft.id)}
          <details>
            <summary><bdi>{draft.kind === 'daily' ? t('Daily note for {date}', { date: draft.date })
              : draft.kind === 'batch' ? t('Batch · Notes: {count}', { count: draft.edits.length })
              : draft.path}</bdi> <span class="muted">{t('from')} <bdi>{draft.client}</bdi></span></summary>
            {#if draft.kind === 'edit'}
              {@render editDiff(draft)}
            {:else if draft.kind === 'batch'}
              {@const selected = selectedEdits[draft.id] ?? []}
              <p class="muted">{t('Choose which edits to apply. Applying the selection dismisses the remaining edits in this proposal.')}</p>
              {#each draft.edits as edit, index (edit.path)}
                <label class="check-label">
                  <input type="checkbox" checked={selected.includes(index)} disabled={busy}
                    onchange={(event) => selectedEdits[draft.id] = event.currentTarget.checked
                      ? [...(selectedEdits[draft.id] ?? []), index]
                      : (selectedEdits[draft.id] ?? []).filter((value) => value !== index)} />
                  <bdi>{edit.path}</bdi>
                </label>
                {@render editDiff(edit)}
              {/each}
            {:else if draft.kind === 'daily'}
              <p class="muted">{t('Use your Daily Notes location and template. If the note already exists, Lode opens it.')}</p>
            {:else}
              <pre>{draft.markdown}</pre>
            {/if}
            <div class="recovery-actions">
              {#if draft.kind === 'edit'}
                <button class="secondary" disabled={busy || !view.applyEdit} onclick={() => change({ action: 'applyEdit', id: draft.id })}>{t('Apply edit')}</button>
              {:else if draft.kind === 'batch'}
                <button class="secondary" disabled={busy || !view.applyBatch || !selectedEdits[draft.id]?.length}
                  onclick={() => change({ action: 'applyBatch', id: draft.id, selected: selectedEdits[draft.id] ?? [] })}>{t('Apply selected edits')}</button>
              {:else if draft.kind === 'daily'}
                <button class="secondary" disabled={busy || !view.saveDaily} onclick={() => change({ action: 'saveDaily', id: draft.id })}>{t('Create or open daily note')}</button>
              {:else}
                <button class="secondary" disabled={busy} onclick={() => change({ action: 'saveDraft', id: draft.id })}>{t('Save new note')}</button>
              {/if}
              <button class="secondary" disabled={busy} onclick={() => change({ action: 'finishDraft', id: draft.id, saved: false })}>{t('Dismiss draft')}</button>
            </div>
          </details>
        {:else}
          <p class="muted setting-description">{t('No drafts are awaiting review.')}</p>
        {/each}
      </fieldset>
    {/if}
  {/if}

  {#if status}
    {#if status.undoBatchId && view.undoBatch}
      {@const id = status.undoBatchId}
      <div class="recovery-actions">
        <button class="secondary" disabled={busy} onclick={() => change({ action: 'undoBatch', id })}>{t('Undo latest MCP batch')}</button>
      </div>
    {/if}
    {#if status.rememberedClients?.length}
      <fieldset class="palette-group">
        <legend>{t('Remembered clients')}</legend>
        <p class="muted">{t('These clients can reconnect after you start sharing their approved folder with matching permissions.')}</p>
        {#each status.rememberedClients as client (client.id)}
          <div class="client">
            <span><bdi>{client.name}</bdi> · <bdi>{client.folder || t('Entire project')}</bdi> · {client.allowEdits ? t('Edits and drafts') : client.allowDrafts ? t('Drafts') : t('Read only')}{#if client.allowAttachments} · {t('PDF attachments')}{/if}</span>
            <div class="recovery-actions">
              {#if !status.sharing && (!client.folder || folders.includes(client.folder))}
                <button class="secondary" disabled={busy} onclick={() => { folder = client.folder; allowDrafts = client.allowDrafts; allowEdits = client.allowEdits; allowAttachments = !!client.allowAttachments; }}>{t('Use approved folder')}</button>
              {/if}
              <button class="secondary" disabled={busy} onclick={() => change({ action: 'revokeClient', id: client.id })}>{t('Revoke access')}</button>
            </div>
          </div>
        {/each}
      </fieldset>
    {/if}
    <fieldset class="palette-group">
      <legend>{t('Recent activity')}</legend>
      <ul class="activity">
        {#each status.activity as event}
          <li>
            <strong>{event.action} · {event.outcome}</strong>
            {#if event.path}<div><bdi>{event.path}</bdi></div>{/if}
            <div class="muted"><bdi>{event.client}</bdi> · <time datetime={new Date(event.time).toISOString()}>{date.format(event.time)}</time></div>
          </li>
        {:else}
          <li class="muted">{t('No activity for this open project.')}</li>
        {/each}
      </ul>
    </fieldset>
  {/if}
</div>

<style>
  summary { cursor: pointer; overflow-wrap: anywhere; }
  pre { max-height: 18rem; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
  .diff > span { display: block; padding: 0.25rem 0.5rem; }
  .diff .removed { background: color-mix(in srgb, #d04444 18%, transparent); }
  .diff .added { background: color-mix(in srgb, #2b9f56 18%, transparent); }

  .client {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .activity {
    list-style: none;
    padding: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }

  .activity li + li {
    margin-top: 0.75rem;
  }
</style>
