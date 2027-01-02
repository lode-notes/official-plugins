<script lang="ts">
  import { t, translateGitMessage } from './translate.js';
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
  const resultLabels = { complete: t('Completed'), skipped: t('Skipped'), paused: t('Paused'), error: t('Failed') };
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
    catch (failure) { if (!signal.aborted) error = translateGitMessage(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending = false; }
  }
</script>

<section class="schedule" aria-label={t('Scheduled Git sync')}>
  <div class="schedule-heading">
    <strong>{t('Automatic sync')}</strong>
    <span>{!saved ? t('Off') : !writable || paused ? t('Paused') : t('On')}</span>
  </div>
  <div class="schedule-controls">
    <label>{t('Direction')}
      <select bind:value={direction} disabled={!editable}>
        <option value="pullOnly">{t('Pull only')}</option>
        <option value="pushOnly">{t('Push only')}</option>
        <option value="twoWay">{t('Two-way')}</option>
      </select>
    </label>
    <label>{t('Run every')}
      <select bind:value={minutes} disabled={!editable}>
        {#each schedule.intervals as interval}
          <option value={interval}>{t('{count} minutes', { count: interval })}</option>
        {/each}
      </select>
    </label>
    <button class="secondary" disabled={!editable || (!!saved && !paused && !edited)}
      onclick={() => change(() => schedule.enable(direction, minutes, signal))}>
      {paused ? t('Review and resume') : saved ? t('Save schedule') : t('Enable schedule')}
    </button>
    {#if saved}
      <button class="secondary" disabled={!writable || busy || pending || scheduleState.running || paused || edited} onclick={() => change(schedule.runNow)}>{t('Run now')}</button>
      <button class="secondary" disabled={pending || scheduleState.running} onclick={() => change(schedule.disable)}>{t('Turn off')}</button>
    {/if}
  </div>
  {#if saved}
    <p class="destination">{saved.target.branch} → {saved.target.upstream} · {saved.target.url}</p>
    {#if scheduleState.running}<p role="status">{t('Syncing Git branch…')}</p>
    {:else if scheduleState.nextRun}<p>{t('Next run at {time}', { time: time(scheduleState.nextRun) })}</p>{/if}
    {#if saved.last}
      {@const last = saved.last}
      <p role="status">{t('{status} at {time}', { status: resultLabels[last.status], time: new Date(last.at).toLocaleString() })} · {last.changedFiles
        ? last.changedFiles === 1 ? t('1 file to review') : t('{count} files to review', { count: last.changedFiles }) : translateGitMessage(last.message)
      }{#if last.ahead && last.behind} · {t('{ahead} ahead · {behind} behind', { ahead: last.ahead, behind: last.behind })}{/if}</p>
      {#if last.changedFiles}<button class="secondary" onclick={onchanges}>{t('View changes')}</button>{/if}
      {#if last.ahead && last.behind}<button class="secondary" onclick={onreview}>{t('Review branches')}</button>{/if}
      {#if onrepair && (last.status === 'error' || (last.status === 'paused' && !last.ahead))}
        <button class="secondary" disabled={busy || scheduleState.running} onclick={onrepair}>{t('Review connection')}</button>
      {/if}
    {/if}
    {#if !scheduleState.backup && saved.remoteChecked}<p>{t('Remote checked ·')} <code title={saved.remoteChecked.commit}>{saved.remoteChecked.commit.slice(0, 10)}</code> · {new Date(saved.remoteChecked.at).toLocaleString()}</p>{/if}
    {#if !scheduleState.backup && saved.lastPush}<p>{t('Last scheduled push ·')} <code title={saved.lastPush.commit}>{saved.lastPush.commit.slice(0, 10)}</code> · {new Date(saved.lastPush.at).toLocaleString()}</p>{/if}
  {:else}
    <p>{t('Runs while the project is open. Pushes send commits you have already made.')}</p>
  {/if}
  {#if !saved?.last && scheduleState.backup?.lastAttempt}
    {@const last = scheduleState.backup.lastAttempt}
    <p>{t('Last attempt · {status} at {time} · {message}', {
      status: resultLabels[last.status], time: new Date(last.at).toLocaleString(), message: translateGitMessage(last.message),
    })}</p>
  {/if}
  {#if lastSuccess}<p>{t('Last successful run · {time}', { time: new Date(lastSuccess).toLocaleString() })}</p>{/if}
  {#if lastPush}
    <p class="destination">{t('Last pushed ·')} <code title={lastPush.commit}>{lastPush.commit.slice(0, 10)}</code>
      · {t('{upstream} at {url}', lastPush)} · {new Date(lastPush.at).toLocaleString()}</p>
  {/if}
  {#if checked}
    <p class="destination">{t('Remote checked ·')} <code title={checked.commit}>{checked.commit.slice(0, 10)}</code>
      · {t('{upstream} at {url}', checked)} · {new Date(checked.at).toLocaleString()}</p>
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
