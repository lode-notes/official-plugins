<script lang="ts">
  import type { PluginProjectFiles } from '../../shared/project-host';
  import { newNotePath, portableFolder } from '../../shared/project-workflows';
  import { emailDestination, emailNote, readEmail } from './email';

  let { settings, signal, projectFiles, onopen }: {
    settings?: Readonly<Record<string, string | boolean | undefined>>;
    signal: AbortSignal;
    projectFiles: PluginProjectFiles;
    onopen(path: string): Promise<void>;
  } = $props();
  let email = $state.raw<Awaited<ReturnType<typeof readEmail>>>();
  let title = $state('');
  let destination = $state('');
  let includeAttachments = $state(true);
  let busy = $state(false);
  let error = $state('');
  let savedPaths = $state.raw<string[]>([]);
  let output = $state('');
  const locked = $derived(busy || savedPaths.length > 0 || !!output);

  async function run(action: () => Promise<void>) {
    if (busy || signal.aborted) return;
    busy = true;
    error = '';
    try { await action(); }
    catch (failure) { if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure); }
    finally { busy = false; }
  }

  async function choose(file: File) {
    email = undefined;
    const draft = await readEmail(file);
    signal.throwIfAborted();
    title = draft.title;
    includeAttachments = settings?.['email-attachments'] !== false;
    const routes = settings?.['email-routes'];
    const fallback = settings?.['email-folder'];
    destination = '';
    email = draft;
    destination = emailDestination(draft.subject, typeof routes === 'string' ? routes : '', typeof fallback === 'string' ? fallback : undefined);
  }

  async function save() {
    if (!email || output) return;
    const requested = portableFolder(destination);
    const name = newNotePath(title);
    const folder = await projectFiles.ensureFolder(requested);
    for (const file of (includeAttachments ? email.attachments : []).slice(savedPaths.length)) {
      signal.throwIfAborted();
      const path = await projectFiles.importFile(folder, file);
      savedPaths = [...savedPaths, path];
    }
    signal.throwIfAborted();
    const note = new File([emailNote(email, name.slice(0, -3), savedPaths)], name, { type: 'text/markdown' });
    output = await projectFiles.importFile(folder, note);
    signal.throwIfAborted();
    await onopen(output);
  }
</script>

<div class="email-import">
  <label>Choose email file
    <input type="file" accept=".eml,message/rfc822" disabled={locked} onchange={(event) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = '';
      if (file) void run(() => choose(file));
    }} />
  </label>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if output}
    <p role="status">Email note saved: {output}</p>
    <button type="button" disabled={busy} onclick={() => run(() => onopen(output))}>Open imported note</button>
  {:else if email}
    <label>Note title <input bind:value={title} disabled={locked} /></label>
    <label>Destination folder <input bind:value={destination} disabled={locked} /></label>
    {#if email.properties.from}<p>From: {email.properties.from}</p>{/if}
    <label>Email body <textarea readonly rows="8" value={email.body}></textarea></label>
    {#if email.attachments.length}
      <label><input type="checkbox" bind:checked={includeAttachments} disabled={locked} /> Include attachments</label>
      <ul aria-label="Email attachments">
        {#each email.attachments as file}<li>{file.name}</li>{/each}
      </ul>
    {/if}
    {#if savedPaths.length && !busy}
      <p role="status">Some attachments are already saved. Retry here to reuse them.</p>
    {/if}
    <button type="button" disabled={busy} onclick={() => run(save)}>{savedPaths.length ? 'Retry save' : 'Save email note'}</button>
  {/if}
</div>

<style>
  .email-import { display: grid; gap: .65rem; }
  label { display: block; }
  label > input:not([type='checkbox']), textarea { display: block; width: 100%; }
  textarea { resize: vertical; }
  p, ul { margin-block: 0; overflow-wrap: anywhere; }
  ul { max-height: 8rem; overflow: auto; }
  button { justify-self: start; }
</style>
