<script lang="ts">
  import { t } from './translate';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { calendarDate, monthWeeks, templateDate } from './markdown';
  import type { TaskEvent } from './timeline';

  let { today, month, selected, events, firstDay = 1, onmonth, onselect, dropDay, ondragover, ondrop, ondragleave }: {
    today: string; month: Date; selected: string; events: ReadonlyMap<string, TaskEvent[]>;
    firstDay?: number;
    onmonth: (month: Date) => void; onselect: (day: string) => void;
    dropDay?: string;
    ondragover: (event: DragEvent, day: string) => void;
    ondrop: (event: DragEvent, day: string) => void;
    ondragleave: (day: string) => void;
  } = $props();
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const weekdays = $derived(Array.from({ length: 7 }, (_, day) => weekday.format(calendarDate(2023, 0, day + firstDay + 1))));
  const weeks = $derived(monthWeeks(month, firstDay));
  const value = $derived(templateDate(month).slice(0, 7));
  const move = (by: number) => onmonth(calendarDate(month.getFullYear(), month.getMonth() + by, 1));
</script>

<div class="task-calendar">
  <div class="calendar-controls">
    <button type="button" class="icon-button" aria-label={t('Previous month')} disabled={value === '0001-01'} onclick={() => move(-1)}><ChevronLeft size={16} /></button>
    <input type="month" value={value} min="0001-01" max="9999-12" aria-label={t('Task calendar month')}
      onchange={(event) => {
        const parsed = /^(\d{4})-(0[1-9]|1[0-2])$/u.exec(event.currentTarget.value);
        if (parsed && Number(parsed[1]) > 0) onmonth(calendarDate(Number(parsed[1]), Number(parsed[2]) - 1, 1));
      }} />
    <button type="button" class="icon-button" aria-label={t('Next month')} disabled={value === '9999-12'} onclick={() => move(1)}><ChevronRight size={16} /></button>
  </div>
  <div class="calendar-grid">
    {#each weekdays as day}<span class="weekday">{day}</span>{/each}
    {#each weeks as week (templateDate(week[0]))}
      {#each week as day (templateDate(day))}
        {@const key = templateDate(day)}
        {@const tasks = events.get(key) ?? []}
        {#if day.getMonth() === month.getMonth()}
          <button type="button" aria-pressed={key === selected} aria-current={key === today ? 'date' : undefined}
            aria-label={tasks.length === 1 ? t('{date}, 1 task', { date: format.format(day) }) : t('{date}, {count} tasks', { date: format.format(day), count: tasks.length })}
            class:drop-target={key === dropDay} onclick={() => onselect(key)}
            ondragover={(event) => ondragover(event, key)} ondrop={(event) => ondrop(event, key)}
            ondragleave={(event) => {
              if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) ondragleave(key);
            }}>
            <span class="calendar-number">{day.getDate()}{#if tasks.length}<small>{tasks.length}</small>{/if}</span>
            {#each tasks.slice(0, 2) as event}
              <span class="calendar-title" title={event.task.title}>{event.task.title || t('Untitled task')}</span>
            {/each}
          </button>
        {:else}<span class="other" aria-hidden="true"></span>{/if}
      {/each}
    {/each}
  </div>
</div>

<style>
  .task-calendar { display: grid; gap: 6px; }
  .calendar-controls { display: flex; gap: 5px; align-items: center; }
  .calendar-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
  .weekday { text-align: center; color: var(--muted); font-size: .8em; }
  .calendar-grid button, .other { text-align: start; border: 1px solid var(--line); border-radius: var(--lode-control-radius); min-height: 54px; padding: 4px; min-width: 0; background: var(--surface); }
  .calendar-grid button { display: flex; flex-direction: column; gap: 2px; }
  .calendar-grid button:hover, .calendar-grid button[aria-pressed='true'] { background: var(--highlight); }
  .calendar-grid button[aria-current='date'] { border-color: var(--accent); }
  .calendar-grid button.drop-target { background: var(--highlight); border: 1px dashed var(--accent); }
  .calendar-number { display: flex; justify-content: space-between; align-items: center; gap: 2px; width: 100%; }
  small { color: var(--accent); }
  .calendar-title { display: block; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .7em; }
  @media (max-width: 600px) { .calendar-title { display: none; } .calendar-grid button, .other { min-height: 29px; } }
</style>
