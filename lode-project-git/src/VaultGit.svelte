<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import type { ProjectGitApi, ProjectGitHost, ProjectGitSchedule } from './host';
  import ConflictEditor from './ConflictEditor.svelte';
  import SyncSchedule from './SyncSchedule.svelte';
  import { gitClient, type Commit, type CommitFile, type Conflict, type Diff, type DiffSource, type GitStatus, type Resolution } from './git';

  let { host, schedule, notes, signal, notePath, initialMode }: {
    host: ProjectGitHost; schedule?: ProjectGitSchedule; notes: ProjectGitApi['notes']; signal: AbortSignal;
    notePath?: string; initialMode?: 'changes' | 'history';
  } = $props();
  const git = untrack(() => gitClient(host, signal));
  let access = $state.raw({ busy: true, writable: false });
  onDestroy(untrack(() => host.watchAccess((next) => { access = next; })));
  let mode = $state<'changes' | 'history'>(untrack(() => initialMode ?? 'changes'));
  let status = $state.raw<GitStatus | null>();
  let history = $state.raw<Commit[]>();
  let selectedCommit = $state.raw<Commit>();
  let files = $state.raw<CommitFile[]>([]);
  let selectedDiff = $state.raw<{ path: string; source: DiffSource; result: Diff }>();
  let conflict = $state.raw<Conflict>();
  let restore = $state.raw<{ path: string; expected: string; markdown: string }>();
  let cancelRestore = $state<HTMLButtonElement>();
  let pending = $state('');
  let error = $state('');
  let notice = $state('');
  let commitMessage = $state('');
  let more = $state(false);
  const changes = $derived(status?.changes.filter((file) => !notePath || file.path === notePath) ?? []);
  const staged = $derived(changes.filter((file) => !file.conflict && file.index !== '.'));
  const working = $derived(changes.filter((file) => file.conflict || file.worktree !== '.'));
  const hasConflicts = $derived(status?.changes.some((file) => file.conflict) ?? false);
  const operationActive = $derived(status?.inProgress || hasConflicts);
  const canChange = $derived(!access.busy && access.writable && !pending);
  const canWrite = $derived(!!status && !status.detached && !operationActive && canChange);
  const canRestore = $derived(!operationActive && canChange);
  const canCommitMerge = $derived(!!host.conflictResolution && !!status?.merging && !status.detached && !hasConflicts && canChange);
  const syncBlocked = $derived(!status?.upstream ? 'Configure an upstream in Git to sync.'
    : status.changes.length ? 'Commit or set aside all project changes before syncing.' : '');
  const diffLines = $derived(selectedDiff?.result.text.split('\n', 3001) ?? []);
  const changeLabel: Record<string, string> = { A: 'Added', D: 'Deleted', M: 'Modified', T: 'Type changed', '?': 'Untracked' };
  const editorText = (markdown: string) => markdown.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');

  onMount(() => {
    void refresh();
  });

  async function run(label: string, action: () => Promise<void>) {
    if (pending) return;
    pending = label;
    error = '';
    try { await action(); }
    catch (failure) { if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure); }
    finally { pending = ''; }
  }

  async function loadHistory(append = false) {
    const previous = append ? history ?? [] : [];
    const page = await git.history(previous.length, status?.head ?? undefined, notePath);
    history = [...previous, ...page];
    more = page.length === 50;
  }

  async function refreshStatus() {
    status = await git.status();
    selectedDiff = undefined;
    conflict = undefined;
    restore = undefined;
    selectedCommit = undefined;
    files = [];
    history = undefined;
    if (!status) return;
    if (mode === 'history') await loadHistory();
    else if (notePath) await loadNoteDiff(notePath);
  }

  function refresh() {
    notice = '';
    return run('Refreshing Git status…', refreshStatus);
  }

  function init() {
    void run('Initializing Git…', async () => {
      await git.init();
      notice = 'Git repository initialized.';
      await refreshStatus();
    });
  }

  function stage(path: string, add: boolean) {
    void run(add ? 'Staging file…' : 'Unstaging file…', async () => {
      notice = '';
      await git.stage(path, add);
      await refreshStatus();
    });
  }

  function commit(event: SubmitEvent) {
    event.preventDefault();
    if (!status || !canWrite || !staged.length || !commitMessage.trim()) return;
    const indexKey = status.indexKey;
    void run('Creating commit…', async () => {
      notice = '';
      const id = await git.commit(commitMessage, indexKey);
      commitMessage = '';
      notice = `Created commit ${id}.`;
      await refreshStatus();
    });
  }

  function sync() {
    if (!canWrite || syncBlocked) return;
    void run('Syncing Git branch…', async () => {
      notice = '';
      try {
        const result = await git.sync();
        if (result === null) return;
        notice = result;
      } catch (failure) {
        await refreshStatus().catch(() => { status = undefined; });
        throw failure;
      }
      await refreshStatus();
    });
  }

  function showMode(next: typeof mode) {
    mode = next;
    conflict = undefined;
    selectedDiff = undefined;
    restore = undefined;
    if (next === 'history' && !history) void run('Loading history…', () => loadHistory());
    else if (next === 'changes' && notePath) {
      const path = notePath;
      void run('Loading diff…', () => loadNoteDiff(path));
    }
  }

  function selectCommit(commit: Commit) {
    void run('Loading commit files…', async () => {
      selectedDiff = undefined;
      restore = undefined;
      if (notePath) {
        selectedCommit = commit;
        await loadDiff(notePath, { kind: 'commit', id: commit.id });
        return;
      }
      const next = await git.commitFiles(commit.id);
      selectedCommit = commit;
      files = next;
    });
  }

  function copyCommitId(id: string) {
    void run('Copying commit ID…', async () => {
      notice = '';
      if (!navigator.clipboard) throw new Error('Clipboard access is unavailable.');
      await navigator.clipboard.writeText(id);
      if (!signal.aborted) notice = 'Copied commit ID.';
    });
  }

  function showDiff(path: string, source: DiffSource) {
    void run('Loading diff…', () => loadDiff(path, source));
  }

  function showConflict(path: string) {
    void run('Loading conflicting versions…', async () => {
      notice = '';
      conflict = await git.conflict(path);
    });
  }

  function resolveConflict(resolution: Resolution) {
    if (!canChange || !conflict) return;
    const { path, key } = conflict;
    void run('Staging conflict resolution…', async () => {
      await git.resolveConflict(path, key, resolution);
      notice = `Resolved and staged ${path}.`;
      await refreshStatus();
    });
  }

  function commitMerge() {
    if (!status || !canCommitMerge) return;
    const { indexKey } = status;
    void run('Committing merge…', async () => {
      const id = await git.commitMerge(indexKey);
      notice = `Created merge commit ${id}.`;
      await refreshStatus();
    });
  }

  async function loadDiff(path: string, source: DiffSource) {
    selectedDiff = undefined;
    restore = undefined;
    selectedDiff = { path, source, result: await git.diff(source, path) };
  }

  async function prepareRestore() {
    if (!canRestore || selectedDiff?.source.kind !== 'commit') return;
    const { path, source } = selectedDiff;
    await run('Loading note revision…', async () => {
      notice = '';
      const [expected, markdown] = await Promise.all([notes.read(path), git.noteRevision(source.id, path)]);
      signal.throwIfAborted();
      if (editorText(markdown) === editorText(expected)) {
        notice = 'The note already matches this revision.';
        return;
      }
      restore = { path, expected, markdown };
    });
    await tick();
    cancelRestore?.focus();
  }

  function restoreRevision() {
    if (!canRestore || !restore) return;
    const { path, expected, markdown } = restore;
    restore = undefined;
    void run('Restoring note…', async () => {
      signal.throwIfAborted();
      await notes.update(path, expected, markdown);
      notice = `Restored ${path}.`;
      await refreshStatus();
    });
  }

  async function loadNoteDiff(path: string) {
    if (working.length) await loadDiff(path, { kind: working[0].worktree === '?' ? 'untracked' : 'working' });
    else if (staged.length) await loadDiff(path, { kind: 'staged' });
  }

  function diffSelected(path: string, source: DiffSource['kind']) {
    return selectedDiff?.path === path && selectedDiff.source.kind === source;
  }
</script>

<div class="git-panel">
  {#if error}<p class="modal-error git-error" role="alert">{error}</p>{/if}
  <div class="toolbar">
    {#if status}
      <div class="branch">
        <strong><GitBranch size={16} /> {status.detached ? 'Detached HEAD' : status.branch}</strong>
        {#if status.upstream}
          <span class="muted">{status.upstream} · {status.ahead} ahead · {status.behind} behind</span>
        {:else}
          <span class="muted">No upstream configured</span>
        {/if}
      </div>
    {/if}
    <div class="toolbar-actions">
      <button class="secondary" disabled={!!pending} onclick={refresh}><RefreshCw size={14} /> Refresh</button>
      {#if status && !notePath}
        <button class="secondary" disabled={!canWrite || !!syncBlocked} title={syncBlocked || 'Fetch, then pull or push'} onclick={sync}><ArrowLeftRight size={14} /> Sync</button>
      {/if}
    </div>
  </div>
  {#if pending}<p class="muted operation" role="status">{pending}</p>{/if}
  {#if notice}<p class="muted operation" role="status">{notice}</p>{/if}
  {#if !access.writable && !notePath}
    <p class="muted">Allow project changes in Official plugins settings to save resolutions and use other Git write actions.</p>
  {/if}
  {#if schedule && !notePath && status !== undefined}
    <SyncSchedule {schedule} {signal} writable={access.writable} busy={access.busy || !!pending}
      ready={!!status?.head && !!status.upstream && !status.detached && !operationActive}
      onresult={() => { if (!pending) void refresh(); }} />
  {/if}
  {#if status === null}
    <p class="muted">No Git repository in this project.</p>
    {#if !notePath}<div><button class="primary" disabled={!!pending || access.busy || !access.writable} onclick={init}>Initialize Git</button></div>{/if}
  {:else if status}
    {#if hasConflicts && host.conflictResolution}
      <p class="muted">Resolve Markdown conflicts here. Use Git for other file types.</p>
    {:else if status.merging && !status.detached && host.conflictResolution}
      <p class="muted">Review the staged files before committing the merge.</p>
    {:else if operationActive}
      <p class="muted">Finish the current operation in Git, then refresh.</p>
    {:else if status.detached}
      <p class="muted">Switch to a branch in Git to stage, commit, or sync.</p>
    {:else if syncBlocked && status.upstream}
      <p class="muted">{syncBlocked}</p>
    {/if}
    <nav aria-label="Git views">
      <button class:primary={mode === 'changes'} class:secondary={mode !== 'changes'} disabled={!!pending} aria-pressed={mode === 'changes'} onclick={() => showMode('changes')}>Changes</button>
      <button class:primary={mode === 'history'} class:secondary={mode !== 'history'} disabled={!!pending} aria-pressed={mode === 'history'} onclick={() => showMode('history')}>History</button>
    </nav>
    {#if notePath}<p><strong>{notePath}</strong></p>{/if}
    {#if conflict}
      {#key conflict}
        <ConflictEditor {conflict} writable={access.writable} busy={access.busy || !!pending} onresolve={resolveConflict} oncancel={() => conflict = undefined} />
      {/key}
    {:else}
    <div class="git-columns">
      <div class="git-list">
        {#if mode === 'changes'}
          {#if !changes.length}<p class="muted">{notePath ? 'No changes to this note.' : 'No changes.'}</p>{/if}
          {#if working.length}
            <h3>Working tree <span>{working.length}</span></h3>
            <ul>
              {#each working as file (file.path)}
                {@const source = file.worktree === '?' ? 'untracked' : 'working'}
                <li class="change-row">
                  <button class="entry" disabled={!!pending} aria-pressed={diffSelected(file.path, source)} onclick={() => showDiff(file.path, { kind: source })}>
                    <span>{file.path}</span><small>{file.conflict ? 'Conflict' : changeLabel[file.worktree] ?? file.worktree}</small>
                  </button>
                  {#if file.conflict && host.conflictResolution && !file.submodule && /\.md$/i.test(file.path)}
                    <button class="secondary stage" disabled={!!pending} aria-label={`${access.writable ? 'Resolve' : 'Review'} ${file.path}`}
                      onclick={() => showConflict(file.path)}>{access.writable ? 'Resolve' : 'Review'}</button>
                  {:else if !notePath && !file.conflict && !file.submodule && !file.path.endsWith('/')}
                    <button class="secondary stage" disabled={!canWrite} aria-label={`Stage ${file.path}`} onclick={() => stage(file.path, true)}>Stage</button>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
          {#if staged.length}
            <h3>Staged <span>{staged.length}</span></h3>
            <ul>
              {#each staged as file (file.path)}
                <li class="change-row">
                  <button class="entry" disabled={!!pending} aria-pressed={diffSelected(file.path, 'staged')} onclick={() => showDiff(file.path, { kind: 'staged' })}>
                    <span>{file.path}</span><small>{changeLabel[file.index] ?? file.index}</small>
                  </button>
                  {#if !notePath && !file.submodule}
                    <button class="secondary stage" disabled={!canWrite} aria-label={`Unstage ${file.path}`} onclick={() => stage(file.path, false)}>Unstage</button>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        {:else if history}
          {#if !history.length}<p class="muted">{notePath ? 'No commits for this note path on this branch.' : 'No commits on this branch.'}</p>{/if}
          <ul>
            {#each history as commit (commit.id)}
              <li>
                <button class="entry" disabled={!!pending} aria-pressed={selectedCommit?.id === commit.id} onclick={() => selectCommit(commit)}>
                  <span>{commit.subject || '(No subject)'}</span>
                  <small><code>{commit.shortId}</code> · {commit.author} · <time datetime={commit.date}>{new Date(commit.date).toLocaleDateString()}</time></small>
                </button>
              </li>
            {/each}
          </ul>
          {#if more}
            <button class="secondary older" disabled={!!pending} onclick={() => run('Loading older commits…', () => loadHistory(true))}>Load older commits</button>
          {/if}
        {/if}
      </div>
      <section class="git-inspect" aria-label="Diff preview">
        {#if mode === 'history' && selectedCommit}
          {@const commit = selectedCommit}
          <header>
            <h3>{commit.subject || '(No subject)'}</h3>
            <div class="toolbar-actions">
              <p class="muted"><code title={commit.id}>{commit.shortId}</code> · {commit.author} · <time datetime={commit.date}>{new Date(commit.date).toLocaleString()}</time></p>
              <button class="secondary" disabled={!!pending} onclick={() => copyCommitId(commit.id)}>Copy commit ID</button>
            </div>
          </header>
          {#if notePath}
            <!-- The note diff is shown below. -->
          {:else if files.length}
            <ul class="commit-files" aria-label="Files in commit">
              {#each files as file (file.path)}
                <li>
                  <button class="entry" disabled={!!pending} aria-pressed={diffSelected(file.path, 'commit')} onclick={() => showDiff(file.path, { kind: 'commit', id: commit.id })}>
                    <span>{file.path}</span><small>{changeLabel[file.status] ?? file.status}</small>
                  </button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted">No files changed in this commit.</p>
          {/if}
        {/if}
        {#if selectedDiff}
          <h3 class="diff-title">{selectedDiff.path}</h3>
          {#if mode === 'history' && selectedDiff.source.kind === 'commit' && /\.md$/i.test(selectedDiff.path) &&
            !files.some((file) => file.path === selectedDiff?.path && file.status === 'D')}
            {#if restore}
              <div class="restore-revision">
                <p>Replace the note with this revision? File Recovery keeps its current content.</p>
                <div class="toolbar-actions">
                  <button class="secondary" bind:this={cancelRestore} onclick={() => restore = undefined}>Cancel</button>
                  <button class="primary" disabled={!canRestore} onclick={restoreRevision}>Restore note</button>
                </div>
              </div>
            {:else}
              <button class="secondary" disabled={!canRestore} onclick={prepareRestore}
                title={!access.writable ? 'Allow project changes in Official plugins settings.' : undefined}>Restore this revision</button>
            {/if}
          {/if}
          {#if selectedDiff.result.text}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll the diff.) -->
            <pre class="patch" tabindex="0" aria-label="Unified diff">{#each diffLines.slice(0, 3000) as line}<span
              class:add={line.startsWith('+') && !line.startsWith('+++')}
              class:remove={line.startsWith('-') && !line.startsWith('---')}
              class:hunk={line.startsWith('@@')}>{line}{'\n'}</span>{/each}</pre>
            {#if selectedDiff.result.truncated || diffLines.length > 3000}
              <p class="muted">Showing the start of a large diff.</p>
            {/if}
          {:else}
            <p class="muted">No text diff for this file.</p>
          {/if}
        {:else if !pending && (mode === 'changes' || !selectedCommit)}
          {#if !notePath || mode === 'history'}
            <p class="muted empty">{mode === 'changes' ? 'Select a file to see its diff.' : notePath ? 'Select a commit to see the note diff.' : 'Select a commit to see its files.'}</p>
          {/if}
        {/if}
      </section>
    </div>
    {#if !notePath && mode === 'changes' && host.conflictResolution && status.merging && !hasConflicts}
      <div><button class="primary" disabled={!canCommitMerge} onclick={commitMerge}>Commit merge</button></div>
    {:else if !notePath && mode === 'changes' && !operationActive && staged.length}
      <form class="git-commit" onsubmit={commit}>
        <label for="git-commit-message">Commit message</label>
        <textarea id="git-commit-message" rows="2" maxlength="4000" bind:value={commitMessage} disabled={!canWrite} required></textarea>
        <div><button class="primary" type="submit" disabled={!canWrite || !commitMessage.trim()}>Commit {staged.length} {staged.length === 1 ? 'file' : 'files'}</button></div>
      </form>
    {/if}
    {/if}
  {/if}
</div>

<style>
  .git-panel { display: grid; gap: 12px; padding: 12px 16px 4px; }
  .git-panel :is(p, h3, ul) { margin: 0; }
  .git-error { white-space: pre-wrap; overflow-wrap: anywhere; }
  .toolbar, .toolbar-actions, .branch strong, nav { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .toolbar { justify-content: space-between; }
  .branch { display: grid; gap: 3px; min-width: 0; overflow-wrap: anywhere; }
  .branch > span, small, .operation { font-size: 0.83rem; }
  .git-columns { display: grid; grid-template-columns: minmax(190px, 1fr) minmax(0, 2fr); gap: 12px; }
  .git-list, .git-inspect { border: 1px solid var(--line); border-radius: var(--lode-control-radius); min-width: 0; }
  .git-list { padding: 8px; max-height: min(57vh, 540px); overflow: auto; }
  .git-inspect { display: grid; align-content: start; gap: 10px; min-height: 240px; padding: 10px; }
  .git-list h3 { display: flex; justify-content: space-between; margin: 6px; }
  h3 { font-size: 0.9rem; overflow-wrap: anywhere; }
  h3 span, small { color: var(--muted); font-weight: normal; }
  ul { list-style: none; padding: 0; }
  .entry { width: 100%; display: grid; gap: 2px; text-align: left; padding: 6px 8px; border-radius: var(--lode-control-radius); overflow-wrap: anywhere; }
  .entry[aria-pressed='true'], .entry:hover:not(:disabled) { background: var(--highlight); }
  .change-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px; }
  .stage { min-height: 26px; margin-inline-end: 4px; padding: 3px 6px; font-size: 0.78rem; }
  .git-commit { display: grid; gap: 6px; }
  .git-commit textarea { min-width: 0; padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--text); resize: vertical; }
  .older { margin-top: 8px; }
  .commit-files { max-height: 150px; overflow: auto; border-block: 1px solid var(--line); }
  .restore-revision { display: grid; gap: 8px; }
  .patch { margin: 0; max-height: min(46vh, 440px); overflow: auto; padding: 8px 0; background: var(--field); border-radius: var(--lode-control-radius); font-size: 0.82rem; }
  .patch span { display: block; min-width: max-content; padding-inline: 8px; white-space: pre; }
  .patch .add { background: color-mix(in srgb, #26a65b 20%, var(--field)); }
  .patch .remove { background: color-mix(in srgb, #e55355 20%, var(--field)); }
  .patch .hunk { color: var(--accent); }
  .empty { padding: 8px; }
  @media (max-width: 620px) {
    .git-columns { grid-template-columns: minmax(0, 1fr); }
    .git-list { max-height: 190px; }
  }
</style>
