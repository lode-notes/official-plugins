<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { ProjectGitSchedule, ScheduleState, SyncDirection, SyncInterval } from './host';

  let { schedule, signal, writable, busy, ready, onresult }: {
    schedule: ProjectGitSchedule; signal: AbortSignal; writable: boolean; busy: boolean; ready: boolean;
    onresult: () => void;
  } = $props();

  let state = $state.raw<ScheduleState>({ running: false });
  let direction = $state<SyncDirection>('pullOnly');
  let minutes = $state<SyncInterval>(15);
  let pending = $state(false);
  let error = $state('');
  const saved = $derived(state.schedule);
  const paused = $derived(saved?.last?.status === 'paused');
  const edited = $derived(!!saved && (saved.direction !== direction || saved.minutes !== minutes));
  const editable = $derived(writable && ready && !busy && !pending && !state.running);
  const resultLabels = { complete: 'Completed', skipped: 'Skipped', paused: 'Paused', error: 'Failed' };
  const time = (timestamp: number) => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  onDestroy(untrack(() => schedule.watch((value) => {
    const previous = state.schedule;
    state = value;
    if (value.schedule && (!previous || value.schedule.direction !== previous.direction || value.schedule.minutes !== previous.minutes)) {
      direction = value.schedule.direction;
      minutes = value.schedule.minutes;
    }
    if (previous && value.schedule?.last?.at !== previous.last?.at && value.schedule?.last?.status === 'complete') onresult();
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
      <button class="secondary" disabled={!writable || busy || pending || state.running || paused || edited} onclick={() => change(schedule.runNow)}>Run now</button>
      <button class="secondary" disabled={pending || state.running} onclick={() => change(schedule.disable)}>Turn off</button>
    {/if}
  </div>
  {#if saved}
    <p class="destination">{saved.target.branch} → {saved.target.upstream} · {saved.target.url}</p>
    {#if state.running}<p role="status">Syncing Git branch…</p>
    {:else if state.nextRun}<p>Next run at <time datetime={new Date(state.nextRun).toISOString()}>{time(state.nextRun)}</time></p>{/if}
    {#if saved.last}<p role="status">{resultLabels[saved.last.status]} at {time(saved.last.at)} · {saved.last.message}</p>{/if}
  {:else}
    <p>Runs while the project is open. Pushes send commits you have already made.</p>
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
