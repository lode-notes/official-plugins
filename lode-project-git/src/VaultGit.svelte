<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import { createTwoFilesPatch } from 'diff';
  import type { ProjectGitApi, ProjectGitHost, ProjectGitSchedule } from './host';
  import ConflictEditor from './ConflictEditor.svelte';
  import SyncSchedule from './SyncSchedule.svelte';
  import { gitClient, type Commit, type CommitFile, type Conflict, type Diff, type DiffSource, type GitStatus, type FirstPublishPreview, type PublishPreview, type RecoveredRef, type Resolution } from './git';

  let { host, schedule, notes, signal, notePath, initialMode, wrapDiffs }: {
    host: ProjectGitHost; schedule?: ProjectGitSchedule; notes: ProjectGitApi['notes']; signal: AbortSignal;
    notePath?: string; initialMode?: 'changes' | 'history'; wrapDiffs?: boolean;
  } = $props();
  const git = untrack(() => gitClient(host, signal));
  let access = $state.raw({ busy: true, writable: false });
  onDestroy(untrack(() => host.watchAccess((next) => { access = next; })));
  let mode = $state<'changes' | 'history'>(untrack(() => initialMode ?? 'changes'));
  let status = $state.raw<GitStatus | null>();
  let recovered = $state<RecoveredRef[]>();
  let recoveryRef = $state<RecoveredRef>();
  let history = $state.raw<Commit[]>();
  let remoteBranches = $state<string[]>();
  let trackingRef = $state('');
  let firstPreview = $state<FirstPublishPreview>();
  let firstPublishing = $state(false);
  let firstRemote = $state('');
  let publishPreview = $state<PublishPreview>();
  let branchReview = $state<{ local: Commit[]; upstream: Commit[] }>();
  let comparing = $state(false);
  let compareFrom = $state('');
  let compareTo = $state('');
  let selectedCommit = $state.raw<Commit>();
  let files = $state.raw<CommitFile[]>([]);
  let selectedDiff = $state.raw<{ path: string; source: DiffSource; result: Diff }>();
  let conflict = $state.raw<Conflict>();
  let restore = $state.raw<{ path: string; expected: string; markdown: string; revision: string; lines?: string[] }>();
  let cancelRestore = $state<HTMLButtonElement>();
  let pending = $state('');
  let error = $state('');
  let notice = $state('');
  let commitMessage = $state('');
  let more = $state(false);
  const changes = $derived(status?.changes.filter((file) => !notePath || file.path === notePath) ?? []);
  const staged = $derived(changes.filter((file) => !file.conflict && file.index !== '.'));
  const working = $derived(changes.filter((file) => file.conflict || file.worktree !== '.'));
  const activeMarkdownConflict = $derived(status?.changes.find((file) => file.conflict && /\.md$/i.test(file.path)));
  const hasConflicts = $derived(status?.changes.some((file) => file.conflict) ?? false);
  const operationActive = $derived(status?.inProgress || hasConflicts);
  const canChange = $derived(!access.busy && access.writable && !pending);
  const canWrite = $derived(!!status && !status.detached && !operationActive && canChange);
  const canRestore = $derived(!operationActive && canChange);
  const canCommitMerge = $derived(!!host.conflictResolution && !!status?.merging && !status.detached && !hasConflicts && canChange);
  const syncBlocked = $derived(!status?.upstream || status.upstreamMissing ? 'Connect an upstream to sync.'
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
    const page = await git.history(previous.length, recoveryRef?.id ?? status?.head ?? undefined, notePath);
    history = [...previous, ...page];
    more = page.length === 50;
  }

  async function refreshStatus() {
    status = await git.status();
    recoveryRef = undefined;
    recovered = undefined;
    selectedDiff = undefined;
    conflict = undefined;
    restore = undefined;
    selectedCommit = undefined;
    comparing = false;
    remoteBranches = undefined;
    branchReview = undefined;
    publishPreview = undefined;
    firstPreview = undefined;
    firstPublishing = false;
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

  function chooseUpstream() {
    void run('Loading remote branches…', async () => {
      remoteBranches = await git.remoteBranches();
      trackingRef = remoteBranches[0] ?? '';
    });
  }

  function connectUpstream() {
    if (!status || !trackingRef || !canWrite) return;
    const branch = status.branch;
    const ref = trackingRef;
    void run('Connecting branch…', async () => {
      await git.connectUpstream(branch, ref);
      await refreshStatus();
      notice = 'Upstream connected.';
    });
  }

  function reviewBranches() {
    void run('Reading branch history…', async () => { branchReview = await git.reviewBranches(); });
  }

  function previewFirstPublish(event: SubmitEvent) {
    event.preventDefault();
    const url = firstRemote.trim();
    if (!canWrite || !url) return;
    void run('Checking the remote…', async () => { firstPreview = await git.previewFirstPublish(url); });
  }

  function publishFirst() {
    if (!canWrite || !firstPreview) return;
    const preview = firstPreview;
    void run('Publishing the branch…', async () => {
      const result = await git.firstPublish(preview);
      firstRemote = '';
      await refreshStatus();
      notice = result;
    });
  }

  function previewPublish() {
    void run('Checking the remote…', async () => {
      publishPreview = undefined;
      const preview = await git.previewPublish();
      status = await git.status();
      publishPreview = preview;
    });
  }

  function mergeReviewed() {
    if (!publishPreview || !canWrite || !publishPreview.review.local.length || !publishPreview.review.upstream.length) return;
    const preview = publishPreview;
    void run('Starting merge…', async () => {
      publishPreview = undefined;
      notice = await git.mergeReviewed(preview);
      mode = 'changes';
      await refreshStatus();
    });
  }

  function publish() {
    if (!publishPreview || !canWrite || publishPreview.review.upstream.length || !publishPreview.review.local.length) return;
    const preview = publishPreview;
    void run('Pushing commits…', async () => {
      publishPreview = undefined;
      const result = await git.publish(preview);
      await refreshStatus();
      notice = result.message;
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

  function showRecovered() {
    if (recovered) { recovered = undefined; return; }
    void run('Reading recovered history…', async () => { recovered = await git.recoveredRefs(); });
  }

  function openRecovery(ref: RecoveredRef) {
    void run('Loading recovered commits…', async () => {
      recoveryRef = ref;
      mode = 'history';
      selectedCommit = undefined;
      selectedDiff = undefined;
      restore = undefined;
      files = [];
      await loadHistory();
    });
  }

  function copyRevision(id: string, path: string) {
    void run('Copying note text…', async () => {
      const text = await git.noteRevision(id, path);
      if (!navigator.clipboard) throw new Error('Clipboard access is unavailable.');
      await navigator.clipboard.writeText(text);
      notice = 'Copied note text.';
    });
  }

  function showMode(next: typeof mode) {
    if (recoveryRef) {
      recoveryRef = undefined;
      history = undefined;
    }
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

  function toggleCompare() {
    comparing = !comparing;
    selectedDiff = undefined;
    restore = undefined;
    if (!comparing) return;
    compareTo = selectedCommit?.id ?? history?.[0]?.id ?? '';
    compareFrom = history?.find((commit) => commit.id !== compareTo)?.id ?? '';
    selectedCommit = undefined;
    files = [];
  }

  function compareRevisions() {
    if (notePath && compareFrom && compareTo && compareFrom !== compareTo) {
      const fromPath = history?.find((commit) => commit.id === compareFrom)?.path ?? notePath;
      const toPath = history?.find((commit) => commit.id === compareTo)?.path ?? notePath;
      showDiff(notePath, { kind: 'compare', from: compareFrom, to: compareTo,
        ...(fromPath === toPath && toPath === notePath ? {} : { fromPath, toPath }) });
    }
  }

  function selectCommit(commit: Commit) {
    comparing = false;
    void run('Loading commit files…', async () => {
      mode = 'history';
      if (!history) await loadHistory();
      selectedDiff = undefined;
      restore = undefined;
      if (notePath) {
        selectedCommit = commit;
        await loadDiff(commit.path ?? notePath, { kind: 'commit', id: commit.id });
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

  async function prepareRestore(id: string, path: string) {
    if (!canRestore) return;
    const workingPath = notePath ?? path;
    await run('Loading note revision…', async () => {
      notice = '';
      const [expected, markdown] = await Promise.all([notes.read(workingPath), git.noteRevision(id, path)]);
      signal.throwIfAborted();
      const current = editorText(expected);
      const historical = editorText(markdown);
      if (historical === current) {
        notice = 'The note already matches this revision.';
        return;
      }
      const revision = `${path} (${id.slice(0, 8)})`;
      const patch = createTwoFilesPatch(workingPath, revision, current, historical, undefined, undefined, { timeout: 100 });
      const lines = patch?.slice(0, -1).split('\n', 3001);
      restore = { path: workingPath, expected, markdown, revision, lines: lines && lines.length <= 3000 ? lines : undefined };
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

{#snippet patchView(lines: string[], label: string)}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll the diff.) -->
  <pre class="patch" class:wrap-diff={wrapDiffs} tabindex="0" aria-label={label}>{#each lines as line}<span
    class:add={line.startsWith('+') && !line.startsWith('+++ ')}
    class:remove={line.startsWith('-') && !line.startsWith('--- ')}
    class:hunk={line.startsWith('@@')}>{line}{'\n'}</span>{/each}</pre>
{/snippet}

<div class="git-panel">
  {#if error}<p class="modal-error git-error" role="alert">{error}</p>{/if}
  <div class="toolbar">
    {#if status}
      <div class="branch">
        <strong><GitBranch size={16} /> {status.detached ? 'Detached HEAD' : status.branch}</strong>
        {#if status.upstreamMissing}
          <span class="muted">{status.upstream} · upstream missing</span>
        {:else if status.upstream}
          <span class="muted">{status.upstream} · {status.ahead} ahead · {status.behind} behind</span>
        {:else}
          <span class="muted">No upstream configured</span>
        {/if}
      </div>
    {/if}
    <div class="toolbar-actions">
      <button class="secondary" disabled={!!pending} onclick={refresh}><RefreshCw size={14} /> Refresh</button>
      {#if status && !notePath}
        {#if host.backupTools && (!status.upstream || status.upstreamMissing) && status.head}
          <button class="secondary" disabled={!canWrite} onclick={chooseUpstream}>Connect upstream…</button>
          {#if !status.upstream}
            <button class="secondary" disabled={!canWrite} onclick={() => firstPublishing = true}>Publish to an empty remote…</button>
          {/if}
        {:else if host.backupTools && status.upstream}
          <button class="secondary" disabled={!!pending} onclick={reviewBranches}>Review branches</button>
        {/if}
        {#if host.backupTools && status.upstream && !status.upstreamMissing && status.head}
          <button class="secondary" disabled={!canWrite} onclick={previewPublish}>Review and push…</button>
        {/if}
        <button class="secondary" disabled={!canWrite || !!syncBlocked} title={syncBlocked || 'Fetch, then pull or push'} onclick={sync}><ArrowLeftRight size={14} /> Sync</button>
      {/if}
    </div>
  </div>
  {#if remoteBranches}
    <div class="toolbar-actions">
      {#if remoteBranches.length}
        <label>Upstream <select bind:value={trackingRef} disabled={!!pending}>
          {#each remoteBranches as ref (ref)}<option value={ref}>{ref.slice('refs/remotes/'.length)}</option>{/each}
        </select></label>
        <button class="primary" disabled={!canWrite || !trackingRef} onclick={connectUpstream}>Connect</button>
      {:else}
        <p class="muted">No fetched branches. Add and fetch a remote in Git, then try again.</p>
      {/if}
      <button class="secondary" onclick={() => remoteBranches = undefined}>Close</button>
    </div>
  {/if}
  {#if recovered}
    <section class="branch-review" aria-label="Recovered Git history">
      {#if recovered.length}
        <ul>{#each recovered as ref (ref.reference)}
          <li><button class="entry" disabled={!!pending} aria-pressed={recoveryRef?.reference === ref.reference}
            onclick={() => openRecovery(ref)}>{ref.label} · <code title={ref.id}>{ref.id.slice(0, 8)}</code></button></li>
        {/each}</ul>
      {:else}
        <p class="muted">No recovered commits in this clone.</p>
      {/if}
    </section>
  {/if}
  {#if firstPublishing && !firstPreview}
    <form class="branch-review" aria-label="Choose publish destination" onsubmit={previewFirstPublish}>
      <div class="toolbar-actions">
        <label>Git remote <input required bind:value={firstRemote} disabled={!!pending} /></label>
        <button class="primary" type="submit" disabled={!canWrite || !firstRemote.trim()}>Preview destination</button>
        <button class="secondary" type="button" disabled={!!pending} onclick={() => firstPublishing = false}>Close</button>
      </div>
    </form>
  {:else if firstPreview}
    <section class="branch-review" aria-label="Publish to an empty remote">
      <p><strong>{firstPreview.branch}</strong> · {firstPreview.url} · <code>{firstPreview.head}</code></p>
      <p class="muted">Publishes this branch and its commit history.</p>
      <button class="secondary" disabled={!!pending} onclick={() => showMode('history')}>Inspect commit in History</button>
      <details><summary>Files in this commit ({firstPreview.files.length})</summary>
        <ul>{#each firstPreview.files.slice(0, 100) as path (path)}<li>{path}</li>{/each}</ul>
        {#if firstPreview.files.length > 100}<p class="muted">Showing the first 100 paths.</p>{/if}
      </details>
      {#if firstPreview.ignored.length}
        <details><summary>Local ignored paths ({firstPreview.ignored.length})</summary>
          <ul>{#each firstPreview.ignored.slice(0, 100) as path (path)}<li>{path}</li>{/each}</ul>
          {#if firstPreview.ignored.length > 100}<p class="muted">Showing the first 100 paths.</p>{/if}
        </details>
      {/if}
      <div class="toolbar-actions">
        <button class="primary" disabled={!canWrite} onclick={publishFirst}>Publish branch</button>
        <button class="secondary" disabled={!!pending} onclick={() => firstPreview = undefined}>Change destination</button>
      </div>
    </section>
  {/if}
  {#if publishPreview}
    {@const preview = publishPreview}
    <section class="branch-review" aria-label="Push preview">
      <p><strong>{preview.target.upstream}</strong> · {preview.target.url}</p>
      <p>Local commit <code>{preview.localHead}</code> · Remote commit <code>{preview.remoteHead}</code></p>
      {#if preview.pending?.length}
        <details><summary>Saved changes outside this push ({preview.pending.length})</summary>
          <ul>{#each preview.pending as file, index (index)}
            <li>{file.path} · {changeLabel[file.worktree === '.' ? file.index : file.worktree] ?? 'Changed'}</li>
          {/each}</ul>
          <button class="secondary" onclick={() => { publishPreview = undefined; showMode('changes'); }}>Choose files to stage in Changes</button>
        </details>
      {/if}
      {#if preview.collisions?.length}
        <details open><summary>Potential collisions ({preview.collisions.length})</summary>
          <ul>{#each preview.collisions as path (path)}<li>{path}</li>{/each}</ul>
        </details>
      {/if}
      {#if preview.review.upstream.length}
        <p class="muted">The upstream has commits to review before pushing.</p>
        <button class="secondary" onclick={() => { branchReview = preview.review; }}>Show commits</button>
        {#if host.reviewedMerge && preview.review.local.length}
          <p class="muted">Start a merge to combine both branches. Review the files before committing.</p>
          <button class="primary" disabled={!canWrite || !!syncBlocked} onclick={mergeReviewed}>Start merge</button>
        {/if}
      {:else if preview.review.local.length}
        <details open><summary>Outgoing commits</summary>
          <ul>{#each preview.review.local as commit (commit.id)}
            <li><button class="entry" disabled={!!pending} onclick={() => selectCommit(commit)}>
              <code title={commit.id}>{commit.shortId}</code> {commit.subject}
            </button></li>
          {/each}</ul>
          {#if preview.review.local.length === 50}<p class="muted">Showing the first 50 commits.</p>{/if}
        </details>
        {#if preview.changes}<details open><summary>File changes</summary><pre>{preview.changes}</pre></details>{/if}
        <p class="muted">A added · M modified · D deleted</p>
      {:else}
        <p class="muted">All commits are on the remote.</p>
      {/if}
      {#if preview.ignored.length}
        <details><summary>Local ignored paths ({preview.ignored.length})</summary>
          <ul>{#each preview.ignored as path (path)}<li>{path}</li>{/each}</ul>
        </details>
      {/if}
      <div class="toolbar-actions">
        <button class="primary" disabled={!canWrite || !!preview.review.upstream.length || !preview.review.local.length} onclick={publish}>Push commits</button>
        <button class="secondary" onclick={() => publishPreview = undefined}>Close</button>
      </div>
    </section>
  {/if}
  {#if branchReview}
    <section class="branch-review" aria-label="Branch review">
      <div class="toolbar-actions">
        <strong>Branch review</strong>
        <span class="muted">From the last fetch</span>
        {#if host.reviewedMerge && branchReview.local.length && branchReview.upstream.length && !publishPreview}
          <button class="secondary" disabled={!canWrite || !!syncBlocked} onclick={previewPublish}>Review merge…</button>
        {/if}
        <button class="secondary" onclick={() => branchReview = undefined}>Close</button>
      </div>
      {#each [{ label: 'Local only', commits: branchReview.local }, { label: 'Upstream only', commits: branchReview.upstream }] as side (side.label)}
        <details open>
          <summary>{side.label} · {side.commits.length === 50 ? '50+' : side.commits.length}</summary>
          <ul>{#each side.commits as commit (commit.id)}
            <li><button class="entry" disabled={!!pending} onclick={() => selectCommit(commit)}>
              <code title={commit.id}>{commit.shortId}</code> {commit.subject}
            </button></li>
          {/each}</ul>
        </details>
      {/each}
    </section>
  {/if}
  {#if pending}<p class="muted operation" role="status">{pending}</p>{/if}
  {#if notice}<p class="muted operation" role="status">{notice}</p>{/if}
  {#if !access.writable && !notePath}
    <p class="muted">Allow project changes in Official plugins settings to save resolutions and use other Git write actions.</p>
  {/if}
  {#if schedule && !notePath && status !== undefined}
    <SyncSchedule {schedule} {signal} writable={access.writable} busy={access.busy || !!pending}
      ready={!!status?.head && !!status.upstream && !status.upstreamMissing && !status.detached && !operationActive}
      onresult={() => { if (!pending) void refresh(); }}
      onchanges={() => showMode('changes')} onreview={reviewBranches}
      onrepair={host.backupTools ? chooseUpstream : undefined} />
  {/if}
  {#if status === null}
    <p class="muted">No Git repository in this project.</p>
    {#if !notePath}<div><button class="primary" disabled={!!pending || access.busy || !access.writable} onclick={init}>Initialize Git</button></div>{/if}
  {:else if status}
    {#if !notePath}
      <div class="toolbar-actions">
        <span class="muted">{status.changes.length} {status.changes.length === 1 ? 'file' : 'files'} to commit</span>
        {#if status.changes.length && mode !== 'changes'}
          <button class="secondary" disabled={!!pending} onclick={() => showMode('changes')}>View changes</button>
        {/if}
        {#if status.upstream && !status.upstreamMissing}
          <span class="muted">{status.ahead} {status.ahead === 1 ? 'commit' : 'commits'} to push</span>
          {#if host.backupTools && canWrite && (status.ahead || status.behind)}
            <button class="secondary" onclick={previewPublish}>{status.behind ? 'Review destination' : 'Review outgoing commits'}</button>
          {/if}
        {/if}
      </div>
    {/if}
    {#if hasConflicts && host.conflictResolution}
      {#if activeMarkdownConflict}
        {@const path = activeMarkdownConflict.path}
        <div class="toolbar-actions"><span class="muted">{path}</span>
          <button class="secondary" disabled={!!pending} onclick={() => { mode = 'changes'; showConflict(path); }}>Review conflict</button>
        </div>
      {/if}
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
      {#if host.recoveredHistory && !notePath}
        <button class="secondary" disabled={!!pending} aria-expanded={!!recovered} onclick={showRecovered}>Recovered history</button>
      {/if}
    </nav>
    {#if recoveryRef}<p class="muted">Recovered · {recoveryRef.label} · <code>{recoveryRef.id.slice(0, 8)}</code></p>{/if}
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
        {#if host.backupTools && mode === 'history' && notePath && (history?.length ?? 0) > 1}
          <button class="secondary" disabled={!!pending} aria-expanded={comparing} onclick={toggleCompare}>
            {comparing ? 'Close comparison' : 'Compare two commits'}
          </button>
          {#if comparing}
            <div class="toolbar-actions">
              <label>From <select bind:value={compareFrom} disabled={!!pending} onchange={() => { selectedDiff = undefined; restore = undefined; }}>
                {#each history ?? [] as commit (commit.id)}
                  <option value={commit.id}>{commit.shortId} · {commit.subject}{commit.path ? " · " + commit.path : ""}</option>
                {/each}
              </select></label>
              <label>To <select bind:value={compareTo} disabled={!!pending} onchange={() => { selectedDiff = undefined; restore = undefined; }}>
                {#each history ?? [] as commit (commit.id)}
                  <option value={commit.id}>{commit.shortId} · {commit.subject}{commit.path ? " · " + commit.path : ""}</option>
                {/each}
              </select></label>
              <button class="primary" disabled={!!pending || compareFrom === compareTo} onclick={compareRevisions}>Compare</button>
            </div>
          {/if}
        {/if}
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
          {@const source = selectedDiff.source}
          {@const path = selectedDiff.path}
          <h3 class="diff-title">{selectedDiff.path}</h3>
          {#if recoveryRef && source.kind === 'commit' && /\.md$/i.test(path) && !files.some((file) => file.path === path && file.status === 'D')}
            <button class="secondary" disabled={!!pending} onclick={() => copyRevision(source.id, path)}>Copy note text</button>
          {/if}
          {#if source.kind === 'compare'}
            {@const { from, to } = source}
            {@const fromPath = source.fromPath ?? path}
            {@const toPath = source.toPath ?? path}
            <dl>
              <dt>From · {fromPath}</dt><dd><code>{from}</code></dd>
              <dt>To · {toPath}</dt><dd><code>{to}</code></dd>
            </dl>
            <div class="toolbar-actions">
              <button class="secondary" title={from} onclick={() => copyCommitId(from)}>Copy from {from.slice(0, 8)}</button>
              <button class="secondary" title={to} onclick={() => copyCommitId(to)}>Copy to {to.slice(0, 8)}</button>
              {#if !history?.find((commit) => commit.id === from)?.deleted && /\.md$/i.test(fromPath)}
                <button class="secondary" disabled={!canRestore} onclick={() => prepareRestore(from, fromPath)}>Restore From revision</button>
              {/if}
              {#if !history?.find((commit) => commit.id === to)?.deleted && /\.md$/i.test(toPath)}
                <button class="secondary" disabled={!canRestore} onclick={() => prepareRestore(to, toPath)}>Restore To revision</button>
              {/if}
            </div>
          {/if}
          {#if mode === 'history'}
            {#if restore}
              <div class="restore-revision">
                <p>Replace <strong>{restore.path}</strong> with <strong>{restore.revision}</strong>? File Recovery keeps its current content.</p>
                {#if restore.lines}
                  {@render patchView(restore.lines, 'Restore preview: current note to selected revision')}
                {:else}
                  <p class="muted">The diff is too large to display. Review both versions below.</p>
                  <label>Current note <textarea readonly rows="6" value={editorText(restore.expected)}></textarea></label>
                  <label>Selected revision <textarea readonly rows="6" value={editorText(restore.markdown)}></textarea></label>
                {/if}
                <div class="toolbar-actions">
                  <button class="secondary" bind:this={cancelRestore} onclick={() => restore = undefined}>Cancel</button>
                  <button class="primary" disabled={!canRestore} onclick={restoreRevision}>Restore note</button>
                </div>
              </div>
            {:else if source.kind === 'commit' && /\.md$/i.test(path) && !selectedCommit?.deleted &&
              !files.some((file) => file.path === path && file.status === 'D')}
              <button class="secondary" disabled={!canRestore} onclick={() => prepareRestore(source.id, path)}
                title={!access.writable ? 'Allow project changes in Official plugins settings.' : undefined}>Restore this revision</button>
            {/if}
          {/if}
          {#if !restore && selectedDiff.result.text}
            {@render patchView(diffLines.slice(0, 3000), 'Unified diff')}
            {#if selectedDiff.result.truncated || diffLines.length > 3000}
              <p class="muted">Showing the start of a large diff.</p>
            {/if}
          {:else if !restore}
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
  .branch-review { max-height: 12rem; overflow: auto; }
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
  .git-commit textarea, .restore-revision textarea { min-width: 0; padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--text); resize: vertical; }
  .older { margin-top: 8px; }
  .commit-files { max-height: 150px; overflow: auto; border-block: 1px solid var(--line); }
  .restore-revision { display: grid; gap: 8px; }
  .restore-revision label { display: grid; gap: 4px; }
  .patch { margin: 0; max-height: min(46vh, 440px); overflow: auto; padding: 8px 0; background: var(--field); border-radius: var(--lode-control-radius); font-size: 0.82rem; }
  .patch span { display: block; min-width: max-content; padding-inline: 8px; white-space: pre; }
  .wrap-diff span { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .patch .add { background: color-mix(in srgb, #26a65b 20%, var(--field)); }
  .patch .remove { background: color-mix(in srgb, #e55355 20%, var(--field)); }
  .patch .hunk { color: var(--accent); }
  .empty { padding: 8px; }
  @media (max-width: 620px) {
    .git-columns { grid-template-columns: minmax(0, 1fr); }
    .git-list { max-height: 190px; }
  }
</style>
