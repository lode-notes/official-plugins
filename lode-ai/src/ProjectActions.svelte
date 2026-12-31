<script lang="ts">
  import { onDestroy } from 'svelte';
  import { actionQuestion, parseActionResponse, taskActionContext, taskActionEdit, type ActionKind } from './ai-actions';
  import { aiQuestionBytes, utf8Size } from './ai-context';
  import type { aiRequestConnection } from './ai-connection';
  import type { AiChatView } from './host';

  let { host, actionFiles, prepareRelocation, read, applyEdits, currentPath, connection, ready, disabled, onbusy }: {
    host: AiChatView['host'];
    actionFiles: NonNullable<AiChatView['actionFiles']>;
    prepareRelocation: NonNullable<AiChatView['prepareRelocation']>;
    read: AiChatView['read'];
    applyEdits: NonNullable<AiChatView['applyEdits']>;
    currentPath: string;
    connection: ReturnType<typeof aiRequestConnection>;
    ready: boolean;
    disabled: boolean;
    onbusy: (busy: boolean) => void;
  } = $props();

  const t = (text: string, values?: Record<string, string>) => host.t?.(text, values)
    ?? text.replace(/\{(\w+)\}/gu, (match, key) => values?.[key] ?? match);
  type Preview = { path: string; before: string; after: string; apply(): Promise<void> }
    & ({ kind: 'task'; line: number } | { kind: 'rename' | 'move' });
  let kind = $state<ActionKind>('rename');
  let files = $state.raw<ReturnType<typeof actionFiles>>([]);
  let path = $state('');
  let filter = $state('');
  let requestText = $state('');
  let request = $state.raw<AbortController>();
  let preview = $state.raw<Preview>();
  let applying = $state(false);
  let error = $state('');
  let status = $state('');
  let mounted = true;

  const eligible = $derived(files.filter((file) => kind === 'rename' || file.kind === 'note'));
  const candidates = $derived(eligible.filter((file) => file.path !== path
    && file.path.toLowerCase().includes(filter.trim().toLowerCase())));
  const question = $derived(actionQuestion(kind, requestText.trim()));

  function refreshFiles() {
    files = actionFiles();
    if (!eligible.some((file) => file.path === path)) {
      path = eligible.some((file) => file.path === currentPath) ? currentPath : '';
    }
  }

  function cancel() {
    request?.abort();
    request = undefined;
    onbusy(false);
  }

  onDestroy(() => { mounted = false; cancel(); });

  async function propose() {
    if (!ready || disabled || request || applying || preview || !path || !requestText.trim() || utf8Size(question) > aiQuestionBytes) return;
    const controller = request = new AbortController();
    const { signal } = controller;
    const target = path;
    const action = kind;
    const prompt = question;
    onbusy(true);
    error = status = '';
    try {
      const tasks = action === 'task' ? taskActionContext(await read(target, signal)) : undefined;
      if (tasks && !tasks.items.length) throw new Error(t('No Markdown tasks were found in this note.'));
      signal.throwIfAborted();
      const reply = await host.ask({ ...connection, question: prompt,
        sources: [{ label: null, markdown: tasks?.markdown ?? target }] }, signal);
      signal.throwIfAborted();
      const invalid = () => new Error(t('The model did not return a valid action for the chosen target.'));
      let data: unknown;
      try { data = parseActionResponse(reply); }
      catch { throw invalid(); }
      if (data === null) throw new Error(t('No action was proposed. Try a more specific request.'));
      if (tasks) {
        const edit = taskActionEdit(tasks, data);
        if (!edit) throw invalid();
        preview = { kind: 'task', path: target, line: edit.line, before: edit.before, after: edit.after,
          apply: () => applyEdits([{ path: target, expected: edit.expected, markdown: edit.markdown }]) };
      } else if (action !== 'task') {
        if (!data || typeof data !== 'object' || !('destination' in data) || typeof data.destination !== 'string') throw invalid();
        const relocation = await prepareRelocation(action, target, data.destination, signal);
        signal.throwIfAborted();
        preview = { kind: action, path: target, before: target, after: relocation.to, apply: relocation.apply };
      }
    } catch (problem) {
      if (!signal.aborted) error = problem instanceof Error ? problem.message : String(problem);
    } finally {
      if (request === controller) {
        request = undefined;
        onbusy(false);
      }
    }
  }

  async function apply() {
    if (!preview || applying || disabled) return;
    const approved = preview;
    preview = undefined;
    applying = true;
    error = status = '';
    onbusy(true);
    try {
      await approved.apply();
      if (mounted) {
        status = t('Approved action applied. Use Undo last project change to revert it.');
        requestText = '';
      }
    } catch (problem) {
      if (mounted) error = t('Could not apply the action: {error}', { error: problem instanceof Error ? problem.message : String(problem) });
    } finally {
      if (mounted) {
        refreshFiles();
        applying = false;
        onbusy(false);
      }
    }
  }
</script>

<details ontoggle={({ currentTarget }) => { if (currentTarget.open) refreshFiles(); }}>
  <summary>{t('Propose project action')}</summary>
  <fieldset disabled={disabled || !!request || applying || !!preview}>
    <label>{t('Action')}
      <select aria-label={t('Action')} bind:value={() => kind, (next: ActionKind) => { kind = next; refreshFiles(); }}>
        <option value="rename">{t('Rename a file')}</option>
        <option value="move">{t('Move a note')}</option>
        <option value="task">{t('Change a task')}</option>
      </select>
    </label>
    <label>{t('Filter action targets')} <input bind:value={filter} /></label>
    <label>{t('Target file')}
      <select aria-label={t('Target file')} bind:value={path}>
        <option value="">{t('Choose a project file')}</option>
        {#if path}<option value={path}>{path}</option>{/if}
        {#each candidates.slice(0, 50) as file (file.path)}<option value={file.path}>{file.path}</option>{/each}
      </select>
    </label>
    {#if candidates.length > 50}<p class="muted">{t('Filter the list to find more files.')}</p>{/if}
    <label>{t('Describe the change')} <textarea bind:value={requestText} rows="2" maxlength="8000"></textarea></label>
    <p class="muted">{kind === 'task'
      ? t('Sends your request and up to 100 Markdown tasks from the chosen note to your configured model.')
      : t('Sends your request and the chosen file path to your configured model.')}</p>
    <button class="secondary" disabled={!ready || !path || !requestText.trim() || utf8Size(question) > aiQuestionBytes}
      onclick={propose}>{t('Generate action preview')}</button>
  </fieldset>
  {#if request}<button class="secondary" onclick={cancel}>{t('Cancel')}</button>{/if}
  {#if preview}
    <div class="action-preview" role="group" aria-label={t('Project action preview')}>
      {#if preview.kind === 'task'}<p>{t('{path}, line {line}', { path: preview.path, line: String(preview.line) })}</p>{/if}
      <strong>{t('Before')}</strong><pre>{preview.before}</pre>
      <strong>{t('After')}</strong><pre>{preview.after}</pre>
      {#if preview.kind !== 'task'}<p class="muted">{t('Lode will update affected project links when applying this change.')}</p>{/if}
      <button class="primary" {disabled} onclick={apply}>{t('Approve and apply')}</button>
      <button class="secondary" onclick={() => preview = undefined}>{t('Discard proposal')}</button>
    </div>
  {/if}
  {#if applying}<p role="status">{t('Applying approved action…')}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
</details>

<style>
  fieldset { display: grid; gap: 6px; }
  label { display: grid; gap: 3px; }
  select, input, textarea { min-width: 0; width: 100%; }
  .action-preview { display: grid; gap: 5px; margin-block: 8px; }
  pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
