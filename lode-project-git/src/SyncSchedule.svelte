<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { ProjectGitSchedule, ScheduleState, SyncDirection, SyncInterval } from './host';

  let { schedule, signal, writable, busy, ready, onresult, onchanges, onreview, onrepair }: {
    schedule: ProjectGitSchedule; signal: AbortSignal; writable: boolean; busy: boolean; ready: boolean;
    onresult: () => void; onchanges: () => void; onreview: () => void; onrepair?: () => void;
  } = $props();

  let scheduleState = $state.raw<ScheduleState>({ running: false });
  let direction = $state<SyncDirection>('pushOnly');
  let minutes = $state<SyncInterval>(15);
  let pending = $state(false);
  let error = $state('');
  const lastPush = $derived(scheduleState.backup?.lastPush);
  const checked = $derived(scheduleState.backup?.remoteChecked);
  const saved = $derived(scheduleState.schedule);
  const lastSuccess = $derived(scheduleState.backup?.lastSuccess ?? saved?.lastSuccess);
  const paused = $derived(saved?.last?.status === 'paused');
  const edited = $derived(!!saved && (saved.direction !== direction || saved.minutes !== minutes));
  const editable = $derived(writable && ready && !busy && !pending && !scheduleState.running);
  const resultLabels = { complete: 'Completed', skipped: 'Skipped', paused: 'Paused', error: 'Failed' };
  const time = (timestamp: number) => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  onDestroy(untrack(() => schedule.watch((value) => {
    const previous = scheduleState.schedule;
    scheduleState = value;
    if (value.schedule && (!previous || value.schedule.direction !== previous.direction || value.schedule.minutes !== previous.minutes)) {
      direction = value.schedule.direction;
      minutes = value.schedule.minutes;
    }
    if (previous && value.schedule?.last?.at !== previous.last?.at && value.schedule?.last) onresult();
  })));

  async function change(action: () => void | Promise<void>) {
    pending = true;
    error = '';
    try { await action(); }
    catch (failure) { if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure); }
    finally { pending = false; }
  }
</script>

<section class="schedule" aria-label="Scheduled Git sync">
  <div class="schedule-heading">
    <strong>Automatic sync</strong>
    <span>{!saved ? 'Off' : !writable || paused ? 'Paused' : 'On'}</span>
  </div>
  <div class="schedule-controls">
    <label>Direction
      <select bind:value={direction} disabled={!editable}>
        <option value="pullOnly">Pull only</option>
        <option value="pushOnly">Push only</option>
        <option value="twoWay">Two-way</option>
      </select>
    </label>
    <label>Run every
      <select bind:value={minutes} disabled={!editable}>
        {#each schedule.intervals as interval}
          <option value={interval}>{interval} minutes</option>
        {/each}
      </select>
    </label>
    <button class="secondary" disabled={!editable || (!!saved && !paused && !edited)}
      onclick={() => change(() => schedule.enable(direction, minutes, signal))}>
      {paused ? 'Review and resume' : saved ? 'Save schedule' : 'Enable schedule'}
    </button>
    {#if saved}
      <button class="secondary" disabled={!writable || busy || pending || scheduleState.running || paused || edited} onclick={() => change(schedule.runNow)}>Run now</button>
      <button class="secondary" disabled={pending || scheduleState.running} onclick={() => change(schedule.disable)}>Turn off</button>
    {/if}
  </div>
  {#if saved}
    <p class="destination">{saved.target.branch} → {saved.target.upstream} · {saved.target.url}</p>
    {#if scheduleState.running}<p role="status">Syncing Git branch…</p>
    {:else if scheduleState.nextRun}<p>Next run at <time datetime={new Date(scheduleState.nextRun).toISOString()}>{time(scheduleState.nextRun)}</time></p>{/if}
    {#if saved.last}
      {@const last = saved.last}
      <p role="status">{resultLabels[last.status]} at {new Date(last.at).toLocaleString()} · {last.changedFiles
        ? `${last.changedFiles} ${last.changedFiles === 1 ? 'file' : 'files'} to review` : last.message
      }{#if last.ahead && last.behind} · {last.ahead} ahead · {last.behind} behind{/if}</p>
      {#if last.changedFiles}<button class="secondary" onclick={onchanges}>View changes</button>{/if}
      {#if last.ahead && last.behind}<button class="secondary" onclick={onreview}>Review branches</button>{/if}
      {#if onrepair && (last.status === 'error' || (last.status === 'paused' && !last.ahead))}
        <button class="secondary" disabled={busy || scheduleState.running} onclick={onrepair}>Review connection</button>
      {/if}
    {/if}
    {#if !scheduleState.backup && saved.remoteChecked}<p>Remote checked · <code title={saved.remoteChecked.commit}>{saved.remoteChecked.commit.slice(0, 10)}</code> · {new Date(saved.remoteChecked.at).toLocaleString()}</p>{/if}
    {#if !scheduleState.backup && saved.lastPush}<p>Last scheduled push · <code title={saved.lastPush.commit}>{saved.lastPush.commit.slice(0, 10)}</code> · {new Date(saved.lastPush.at).toLocaleString()}</p>{/if}
  {:else}
    <p>Runs while the project is open. Pushes send commits you have already made.</p>
  {/if}
  {#if !saved?.last && scheduleState.backup?.lastAttempt}
    {@const last = scheduleState.backup.lastAttempt}
    <p>Last attempt · {resultLabels[last.status]} at {new Date(last.at).toLocaleString()} · {last.message}</p>
  {/if}
  {#if lastSuccess}<p>Last successful run · {new Date(lastSuccess).toLocaleString()}</p>{/if}
  {#if lastPush}
    <p class="destination">Last pushed · <code title={lastPush.commit}>{lastPush.commit.slice(0, 10)}</code>
      · {lastPush.upstream} at {lastPush.url} · {new Date(lastPush.at).toLocaleString()}</p>
  {/if}
  {#if checked}
    <p class="destination">Remote checked · <code title={checked.commit}>{checked.commit.slice(0, 10)}</code>
      · {checked.upstream} at {checked.url} · {new Date(checked.at).toLocaleString()}</p>
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
</section>

<style>
  .schedule { display: grid; gap: .45rem; padding: .7rem 0; border-block: 1px solid var(--line); }
  .schedule-heading, .schedule-controls { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; }
  .schedule-controls label { display: flex; align-items: center; gap: .4rem; }
  .schedule p { margin: 0; }
  .destination { overflow-wrap: anywhere; }
</style>
