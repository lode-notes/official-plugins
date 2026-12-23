<script lang="ts">
  import { onMount } from 'svelte';
  import type { McpRequest, McpStatus, McpView } from './host';
  import { mcpConfig, type McpConfigFormat } from './mcp-config';
  import { mcpWorkflows } from './mcp-workflows';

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
        if (!view.applyEdit) throw new Error('Update Lode Desktop to apply edits.');
        update(await view.applyEdit(request.id));
      } else if (request.action === 'saveDraft') {
        update(await view.saveDraft(request.id));
      } else if (request.action === 'applyBatch') {
        if (!view.applyBatch) throw new Error('Update Lode Desktop to apply batches.');
        update(await view.applyBatch(request.id, request.selected));
        delete selectedEdits[request.id];
      } else if (request.action === 'undoBatch') {
        if (!view.undoBatch) throw new Error('Update Lode Desktop to undo batches.');
        update(await view.undoBatch(request.id));
      } else if (request.action === 'saveDaily') {
        if (!view.saveDaily) throw new Error('Update Lode Desktop to create daily notes.');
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
</script>

{#snippet editDiff(edit: { oldText: string; newText: string; line: number; column: number })}
  {@const markWhitespace = edit.oldText.replace(/\s/g, '') === edit.newText.replace(/\s/g, '')}
  <p class="muted">Line {edit.line}, column {edit.column}</p>
  <pre class="diff" aria-label="Proposed text diff"><span class="removed"><span aria-hidden="true">− </span><bdi>{diffText(edit.oldText, markWhitespace)}</bdi></span>{#if edit.newText}<span class="added"><span aria-hidden="true">+ </span><bdi>{diffText(edit.newText, markWhitespace)}</bdi></span>{/if}</pre>
{/snippet}

<div class="layout-settings">
  <fieldset class="palette-group">
    <legend>Share project notes</legend>
    <p class="muted setting-description">
      Allow desktop MCP clients to browse, search, and read saved Markdown in <strong>{view.name}</strong>.
      Approve a new connection in Lode. Sharing ends when you switch projects, close this window, or quit Lode.
      Hiding Lode in the tray keeps sharing active.
    </p>
    {#if status?.sharing}
      {@const sharing = status.sharing}
      <p>Sharing <strong>{sharing.folder || 'Entire project'}</strong> on this computer.
        {sharing.allowEdits ? 'New note and edit proposals are allowed.'
          : sharing.allowDrafts ? 'New note proposals are allowed.' : 'Read-only access.'}</p>
      {#if sharing.semanticModel}<p class="muted">Hybrid search uses local Ollama with <bdi>{sharing.semanticModel}</bdi>.</p>{/if}
      {#if sharing.allowAttachments}<p class="muted">Approved clients can search PDF text in this folder.</p>{/if}
      <div class="layout-controls">
        <label>Configuration format
          <select bind:value={configFormat}>
            <option value="json">JSON (mcpServers)</option>
            <option value="vscode">VS Code (mcp.json)</option>
            <option value="codex">Codex (config.toml)</option>
          </select>
        </label>
        <label>Streamable HTTP URL<input readonly value={sharing.url} /></label>
        <label>Authorization header<input type="password" readonly value={`Bearer ${sharing.token}`} /></label>
      </div>
      <div class="recovery-actions">
        <button class="secondary" onclick={() => copy(mcpConfig(configFormat, sharing.url, sharing.token))}>Copy client configuration</button>
        <button class="secondary" onclick={() => copy(sharing.url)}>Copy URL</button>
        <button class="secondary" onclick={() => copy(`Bearer ${sharing.token}`)}>Copy authorization value</button>
        {#if status.rememberedClients}
          <button class="secondary" disabled={busy} onclick={() => change({ action: 'testConnection' })}>Test connection</button>
        {/if}
        <button class="secondary" disabled={busy} onclick={() => change({ action: 'stop' })}>Stop sharing</button>
      </div>
      <p class="muted setting-description">
        Add the copied configuration to your client’s private settings, start its MCP server entry, and approve the prompt in Lode.
        Copy a fresh configuration after restarting sharing, or remember the approved client below.
      </p>
      {#if diagnostic}<p role="status">{diagnostic}</p>{/if}
      <details>
        <summary>Troubleshoot a client connection</summary>
        <ul>
          <li>If no approval prompt appears, check that the client uses Streamable HTTP, the current URL, and an Authorization header with the copied bearer token.</li>
          <li>If approval expired, reconnect from the client and approve within 45 seconds.</li>
          <li>If a remembered connection is refused, start sharing the same folder with the same proposal and PDF permissions. If access was revoked, copy a fresh configuration and approve it in Lode.</li>
        </ul>
      </details>
    {:else if status}
      <div class="layout-controls">
        <label>Folder to share
          <select bind:value={folder} disabled={busy}>
            <option value=".">Choose folder…</option>
            <option value="">Entire project</option>
            {#each folders as path (path)}
              <option value={path}>{path}</option>
            {/each}
          </select>
        </label>
      </div>
      <label class="check-label"><input type="checkbox" bind:checked={allowDrafts} disabled={busy} /> Allow draft proposals</label>
      {#if allowDrafts && status.rememberedClients}
        <label class="check-label"><input type="checkbox" bind:checked={allowEdits} disabled={busy} /> Allow edits to existing notes</label>
      {/if}
      <p class="muted setting-description">Review proposals in Lode before they’re saved.</p>
      {#if status.attachmentSearchAvailable}
        <label class="check-label"><input type="checkbox" bind:checked={allowAttachments} disabled={busy} /> Include PDF attachments</label>
        <p class="muted setting-description">Approved clients can search text from PDFs and open citations at the matching page.</p>
      {/if}
      {#if status.rememberedClients}
        <label class="check-label"><input type="checkbox" bind:checked={semanticSearch} disabled={busy} /> Include local semantic search</label>
        {#if semanticSearch}
          <label>Installed Ollama embedding model <input bind:value={semanticModel} maxlength="120" disabled={busy} /></label>
          <p class="muted setting-description">Start Ollama on this computer and install the model first. Search sends passages from this share to local Ollama and can fall back to keywords.</p>
        {/if}
      {/if}
      <div class="recovery-actions">
        <button class="secondary" disabled={busy || folder === '.' || (semanticSearch && !semanticModel.trim())}
          onclick={() => change({ action: 'start', folder, allowDrafts, allowEdits: allowDrafts && allowEdits,
            allowAttachments: status?.attachmentSearchAvailable ? allowAttachments : undefined,
            semanticModel: semanticSearch ? semanticModel.trim() : undefined, workflows: mcpWorkflows })}>Start sharing</button>
      </div>
    {:else if !refreshError}
      <p class="muted setting-description" role="status">Checking sharing status…</p>
    {/if}
    {#if error || refreshError}<p role="alert">{error || refreshError}</p>{/if}
  </fieldset>

  {#if status?.sharing}
    {#if status.rememberedClients}
      <fieldset class="palette-group">
        <legend>Workflows</legend>
        <p class="muted">Choose a Lode workflow in your client’s MCP prompts menu, or ask your client to use the <code>get_workflow</code> tool.</p>
        <ul>
          {#each mcpWorkflows as workflow (workflow.name)}<li>{workflow.title}</li>{/each}
        </ul>
      </fieldset>
    {/if}
    <fieldset class="palette-group">
      <legend>Approved connections</legend>
      {#each status.sharing.clients as client (client.id)}
        <div class="client">
          <span><bdi>{client.name}</bdi>{#if client.ready === false} <span class="muted">Finishing setup</span>{/if}</span>
          <div class="recovery-actions">
            {#if client.ready && !client.remembered && status.rememberedClients}
              <button class="secondary" disabled={busy} onclick={() => change({ action: 'rememberClient', id: client.id })}>Remember</button>
            {/if}
            <button class="secondary" aria-label={`Disconnect ${client.name}`} disabled={busy} onclick={() => change({ action: 'disconnect', id: client.id })}>Disconnect</button>
          </div>
        </div>
      {:else}
        <p class="muted setting-description">No approved clients are connected.</p>
      {/each}
      {#if rememberedConfig}
        {@const config = rememberedConfig}
        <p role="status">Replace the Lode entry in this client’s private settings with its remembered configuration, then reconnect.</p>
        <button class="secondary" onclick={() => copy(mcpConfig(configFormat, config.url, config.token))}>Copy remembered configuration</button>
      {/if}
    </fieldset>
    {#if status.sharing.allowDrafts}
      <fieldset class="palette-group">
        <legend>Draft proposals</legend>
        {#each status.sharing.drafts as draft (draft.id)}
          <details>
            <summary><bdi>{draft.kind === 'daily' ? `Daily note for ${draft.date}` : draft.kind === 'batch' ? `Batch · ${draft.edits.length} ${draft.edits.length === 1 ? 'note' : 'notes'}` : draft.path}</bdi> <span class="muted">from <bdi>{draft.client}</bdi></span></summary>
            {#if draft.kind === 'edit'}
              {@render editDiff(draft)}
            {:else if draft.kind === 'batch'}
              {@const selected = selectedEdits[draft.id] ?? []}
              <p class="muted">Choose which edits to apply. Applying the selection dismisses the remaining edits in this proposal.</p>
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
              <p class="muted">Use your Daily Notes location and template. If the note already exists, Lode opens it.</p>
            {:else}
              <pre>{draft.markdown}</pre>
            {/if}
            <div class="recovery-actions">
              {#if draft.kind === 'edit'}
                <button class="secondary" disabled={busy || !view.applyEdit} onclick={() => change({ action: 'applyEdit', id: draft.id })}>Apply edit</button>
              {:else if draft.kind === 'batch'}
                <button class="secondary" disabled={busy || !view.applyBatch || !selectedEdits[draft.id]?.length}
                  onclick={() => change({ action: 'applyBatch', id: draft.id, selected: selectedEdits[draft.id] ?? [] })}>Apply selected edits</button>
              {:else if draft.kind === 'daily'}
                <button class="secondary" disabled={busy || !view.saveDaily} onclick={() => change({ action: 'saveDaily', id: draft.id })}>Create or open daily note</button>
              {:else}
                <button class="secondary" disabled={busy} onclick={() => change({ action: 'saveDraft', id: draft.id })}>Save new note</button>
              {/if}
              <button class="secondary" disabled={busy} onclick={() => change({ action: 'finishDraft', id: draft.id, saved: false })}>Dismiss draft</button>
            </div>
          </details>
        {:else}
          <p class="muted setting-description">No drafts are awaiting review.</p>
        {/each}
      </fieldset>
    {/if}
  {/if}

  {#if status}
    {#if status.undoBatchId && view.undoBatch}
      {@const id = status.undoBatchId}
      <div class="recovery-actions">
        <button class="secondary" disabled={busy} onclick={() => change({ action: 'undoBatch', id })}>Undo latest MCP batch</button>
      </div>
    {/if}
    {#if status.rememberedClients?.length}
      <fieldset class="palette-group">
        <legend>Remembered clients</legend>
        <p class="muted">These clients can reconnect after you start sharing their approved folder with matching permissions.</p>
        {#each status.rememberedClients as client (client.id)}
          <div class="client">
            <span><bdi>{client.name}</bdi> · <bdi>{client.folder || 'Entire project'}</bdi> · {client.allowEdits ? 'Edits and drafts' : client.allowDrafts ? 'Drafts' : 'Read only'}{client.allowAttachments ? ' · PDF attachments' : ''}</span>
            <div class="recovery-actions">
              {#if !status.sharing && (!client.folder || folders.includes(client.folder))}
                <button class="secondary" disabled={busy} onclick={() => { folder = client.folder; allowDrafts = client.allowDrafts; allowEdits = client.allowEdits; allowAttachments = !!client.allowAttachments; }}>Use approved folder</button>
              {/if}
              <button class="secondary" disabled={busy} onclick={() => change({ action: 'revokeClient', id: client.id })}>Revoke access</button>
            </div>
          </div>
        {/each}
      </fieldset>
    {/if}
    <fieldset class="palette-group">
      <legend>Recent activity</legend>
      <ul class="activity">
        {#each status.activity as event}
          <li>
            <strong>{event.action} · {event.outcome}</strong>
            {#if event.path}<div><bdi>{event.path}</bdi></div>{/if}
            <div class="muted"><bdi>{event.client}</bdi> · <time datetime={new Date(event.time).toISOString()}>{date.format(event.time)}</time></div>
          </li>
        {:else}
          <li class="muted">No activity for this open project.</li>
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
