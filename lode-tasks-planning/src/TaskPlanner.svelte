<script lang="ts">
  import { tick, untrack } from 'svelte';
  import CalendarDays from '@lucide/svelte/icons/calendar-days';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Columns2 from '@lucide/svelte/icons/columns-2';
  import Inbox from '@lucide/svelte/icons/inbox';
  import List from '@lucide/svelte/icons/list';
  import Plus from '@lucide/svelte/icons/plus';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import { boardTaskKeys, loadBoardOrder, saveBoardOrder, sortLane } from './board-order';
  import { calendarDate, shiftDay, templateDate, type JournalKind } from './markdown';
  import { agendaRanges, loadSettings, maxPlannerFilterName, planningDates, saveSettings } from './settings';
  import type { InboxDateFilter, PlannerFilters, PlannerView, SavedPlannerFilter } from './settings';
  import type { PlanningState } from './state.svelte';
  import { taskPriorities, plannerStates } from './metadata';
  import { t } from './translate';
  import type { TaskStatus } from './metadata';
  import { taskDate } from './recurrence';
  import { changeTaskStatus, editTaskCard, editTaskDetails, moveTaskDate, newTaskLine } from './tasks';
  import type { CardDetails, PlannedTask, TaskDateField, TaskDetails } from './tasks';
  import { compareTasks, taskDateLabels, taskEvents, taskKey } from './timeline';
  import type { TaskEvent } from './timeline';
  import TaskCalendar from './TaskCalendar.svelte';
  import TaskCard from './TaskCard.svelte';
  import TaskForm from './TaskForm.svelte';

  let { planning, project, initialNote, initialCalendarDate, initialFilter, createTask, onopen, onjournal }: {
    planning: PlanningState; project: string; initialNote?: string; initialCalendarDate?: Date;
    initialFilter?: InboxDateFilter; createTask?: boolean;
    onopen: (task: PlannedTask) => void | Promise<void>;
    onjournal?: (kind: JournalKind, date: Date) => void | Promise<void>;
  } = $props();

  const views = [
    { id: 'inbox', title: t('Inbox'), icon: Inbox },
    { id: 'calendar', title: t('Calendar'), icon: CalendarDays },
    { id: 'agenda', title: t('Agenda'), icon: List },
    { id: 'board', title: t('Kanban'), icon: Columns2 },
  ] as const;
  const dragType = 'application/x-lode-planned-task';
  type BoardDrop = { status: TaskStatus; target?: string; edge?: 'before' | 'after' };
  const pageSize = 40;
  const readableDay = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
  const now = new Date();
  const today = templateDate(now);
  const calendarStart = untrack(() => initialCalendarDate ?? now);
  const settings = untrack(() => loadSettings(project));
  let view = $state<PlannerView>(untrack(() => initialCalendarDate ? 'calendar' : initialFilter ? 'inbox' : settings.view));
  let filters = $state<PlannerFilters>({
    query: '', priority: '', status: '', showDone: settings.showDone, dateMode: settings.dateMode,
    inboxFilter: untrack(() => initialFilter ?? ''), dependencyFilter: '',
  });
  let savedFilters = $state.raw(settings.savedFilters);
  let selectedFilter = $state('');
  let namingFilter = $state(false);
  let filterName = $state('');
  let filterNameInput = $state<HTMLInputElement>();
  let saveFilterButton: HTMLButtonElement;
  let month = $state(calendarDate(calendarStart.getFullYear(), calendarStart.getMonth(), 1));
  let day = $state(templateDate(calendarStart));
  let agendaStart = $state(today);
  let agendaLength = $state(settings.agendaLength);
  let form = $state.raw<{ task?: PlannedTask; day?: string } | undefined>(untrack(() => createTask ? {} : undefined));
  let dragging = $state.raw<PlannedTask>();
  let draggedDateField = $state<TaskDateField>();
  let dropDay = $state<string>();
  let boardDrop = $state.raw<BoardDrop>();
  let boardOrder = $state.raw(untrack(() => loadBoardOrder(project)));
  let limit = $state(pageSize);
  let saving = $state(false);
  let error = $state('');
  let feedback = $state('');
  const busy = $derived(saving);
  const blocked = $derived(planning.blocked);
  const sortedTasks = $derived([...planning.tasks].sort(compareTasks));
  const matches = $derived.by(() => {
    const words = filters.query.toLowerCase().trim().split(/\s+/u).filter(Boolean);
    return sortedTasks.filter((task) => {
      if (filters.priority && task.priority !== filters.priority) return false;
      if (filters.status && task.status !== filters.status) return false;
      const text = [task.title, task.path, task.repeat, task.assignee].join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    });
  });
  const visible = $derived(matches.filter((task) => filters.status === 'done' || filters.showDone || !task.checked));
  const taskStatuses = $derived(plannerStates(settings.states, sortedTasks));
  const boardKeys = $derived(boardTaskKeys(planning.tasks));
  const lanes = $derived(taskStatuses.map((lane) => ({
    ...lane, tasks: sortLane(sortedTasks.filter((task) => task.status === lane.id), boardKeys, boardOrder[lane.id]),
  })));
  const columns = $derived.by(() => {
    const matching = new Set(matches);
    return lanes.map((lane) => ({ ...lane, tasks: lane.tasks.filter((task) => matching.has(task)) }));
  });
  const events = $derived(taskEvents(visible, filters.dateMode));
  const selectedDate = $derived(taskDate(day) ?? now);
  const selectedEvents = $derived(events.get(day) ?? []);
  const agendaDays = $derived.by(() => {
    const start = taskDate(agendaStart) ?? now;
    return Array.from({ length: agendaLength }, (_, step) => shiftDay(start, step))
      .filter((date) => date.getFullYear() <= 9999).map((date) => ({ date, tasks: events.get(templateDate(date)) ?? [] }));
  });
  const agendaCount = $derived(agendaDays.reduce((total, current) => total + current.tasks.length, 0));
  const inbox = $derived(visible.filter((task) => {
    const { dependencyFilter, inboxFilter } = filters;
    if (dependencyFilter === 'blocked' && !blocked.has(task)) return false;
    if (dependencyFilter === 'unblocked' && (task.checked || blocked.has(task))) return false;
    if (inboxFilter === 'overdue') return !task.checked && task.due && task.due < today;
    const dates = [task.due, task.scheduled, task.start];
    if (inboxFilter === 'today') return dates.includes(today);
    return inboxFilter !== 'upcoming' || dates.some((date) => date && date > today);
  }));
  const overdue = $derived(inbox.filter((task) => !task.checked && task.due && task.due < today).length);

  function filtersChanged() {
    selectedFilter = '';
    limit = pageSize;
  }

  function switchView(next: PlannerView) {
    if (next !== view) selectedFilter = '';
    view = next;
    limit = pageSize;
    endDrag();
  }

  function applyFilter(name: string) {
    const saved = savedFilters.find((item) => item.name === name);
    if (!saved) return;
    const { name: selected, view: savedView, ...values } = saved;
    switchView(savedView);
    filters = values;
    selectedFilter = selected;
  }

  async function toggleFilterName() {
    namingFilter = !namingFilter;
    filterName = '';
    if (namingFilter) {
      await tick();
      filterNameInput?.focus();
    } else saveFilterButton.focus();
  }

  function changeSavedFilters(change: (current: SavedPlannerFilter[]) => SavedPlannerFilter[], message: string) {
    error = feedback = '';
    try {
      const current = loadSettings(project);
      const next = change(current.savedFilters);
      saveSettings(project, { ...current, savedFilters: next });
      savedFilters = next;
      feedback = message;
      return true;
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
      return false;
    }
  }

  function saveFilter(event: SubmitEvent) {
    event.preventDefault();
    const name = filterName.trim();
    if (changeSavedFilters((current) => {
      if (!name || name.length > maxPlannerFilterName) throw new Error(t('Enter a name for the saved filter.'));
      if (current.some((filter) => filter.name.toLowerCase() === name.toLowerCase())) {
        throw new Error(t('A saved filter already uses that name.'));
      }
      return [...current, { ...filters, view, name }];
    }, t('Filter saved.'))) {
      selectedFilter = name;
      void toggleFilterName();
    }
  }

  function removeFilter() {
    if (changeSavedFilters((current) => current.filter(({ name }) => name !== selectedFilter), t('Filter removed.'))) {
      selectedFilter = '';
    }
  }

  function chooseMonth(next: Date) {
    month = next;
    if (!day.startsWith(templateDate(next).slice(0, 7))) day = templateDate(next);
    limit = pageSize;
  }

  function shiftAgenda(by: number) {
    const shifted = shiftDay(taskDate(agendaStart) ?? now, by);
    if (shifted.getFullYear() >= 1 && shifted.getFullYear() <= 9999) agendaStart = templateDate(shifted);
    limit = pageSize;
  }

  function edit(task?: PlannedTask) {
    error = feedback = '';
    form = { task, day: view === 'calendar' ? day : undefined };
  }

  async function mutate(action: () => Promise<void>, success?: string) {
    if (busy) return false;
    saving = true;
    error = feedback = '';
    try { await action(); if (success) feedback = success; return true; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); return false; }
    finally { saving = false; }
  }

  function save(details: TaskDetails, path?: string) {
    const current = form;
    if (!current) return;
    return mutate(async () => {
      if (current.task) await planning.saveEdits(current.task, editTaskDetails(current.task, details));
      else await planning.addTask(newTaskLine(details), path ?? settings.inbox);
      form = undefined;
    }, current.task ? t('Task saved') : t('Task added'));
  }

  function statusTask(task: PlannedTask, status: TaskStatus) {
    return mutate(() => planning.saveEdits(task, changeTaskStatus(task, status)));
  }

  function saveCardDetails(task: PlannedTask, details: CardDetails) {
    return mutate(() => planning.saveEdits(task, editTaskCard(task, details)), t('Task saved'));
  }

  function beginDrag(event: DragEvent, task: PlannedTask, field?: TaskDateField) {
    if (busy || !event.dataTransfer || !(event.target instanceof Element) || event.target.closest('button, input, select')) {
      event.preventDefault();
      return;
    }
    dragging = task;
    draggedDateField = field;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(dragType, taskKey(task));
  }

  function endDrag() {
    dragging = undefined;
    draggedDateField = undefined;
    boardDrop = undefined;
    dropDay = undefined;
  }

  function boardDestination(event: DragEvent, status: TaskStatus): BoardDrop {
    const card = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-task-key]') : null;
    if (!card) return { status };
    const { top, height } = card.getBoundingClientRect();
    return { status, target: card.dataset.taskKey, edge: event.clientY < top + height / 2 ? 'before' : 'after' };
  }

  function dragOver(event: DragEvent, status: TaskStatus) {
    if (!dragging || busy || !event.dataTransfer?.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const destination = boardDestination(event, status);
    boardDrop = destination.target === taskKey(dragging) ? undefined : destination;
  }

  function drop(event: DragEvent, status: TaskStatus) {
    const task = dragging;
    if (!task || event.dataTransfer?.getData(dragType) !== taskKey(task)) return;
    event.preventDefault();
    const destination = boardDestination(event, status);
    endDrag();
    void moveCard(task, destination);
  }

  function moveCard(task: PlannedTask, { status, target, edge }: BoardDrop) {
    const key = boardKeys.get(task);
    if (!key || target === taskKey(task) || planning.snapshot.indexing) return;
    const lane = lanes.find(({ id }) => id === status)!;
    const remaining = lane.tasks.filter((item) => item !== task);
    const neighbor = target ? remaining.findIndex((item) => taskKey(item) === target) : remaining.length;
    if (neighbor < 0) return;
    const index = neighbor + (edge === 'after' ? 1 : 0);
    if (task.status === status && lane.tasks[index] === task) return;
    const order = remaining.map((item) => boardKeys.get(item)!);
    order.splice(index, 0, key);
    const next = { ...boardOrder, [status]: order };
    if (task.status !== status) next[task.status] = boardOrder[task.status]?.filter((item) => item !== key);
    return mutate(async () => {
      await planning.saveEdits(task, changeTaskStatus(task, status));
      saveBoardOrder(project, next);
      boardOrder = next;
    }, t('Card moved to {lane}.', { lane: lane.label }));
  }

  function dragOverDay(event: DragEvent, date: string) {
    if (!dragging || !draggedDateField || dragging[draggedDateField] === date || busy ||
        !event.dataTransfer?.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    dropDay = date;
  }

  function dropOnDay(event: DragEvent, date: string) {
    const task = dragging;
    const field = draggedDateField;
    if (!task || !field || event.dataTransfer?.getData(dragType) !== taskKey(task)) return;
    event.preventDefault();
    endDrag();
    if (task[field] !== date) void mutate(() => planning.saveEdits(task, moveTaskDate(task, field, date)));
  }
</script>

{#snippet taskRows(items: readonly PlannedTask[], label: string)}
  <ul class="task-rows" aria-label={label}>
    {#each items as task (taskKey(task))}
      <TaskCard {taskStatuses} {task} {today} {busy} blocked={blocked.get(task)} onstatus={statusTask} onedit={edit} {onopen} />
    {/each}
  </ul>
{/snippet}

{#snippet datedRows(items: readonly TaskEvent[], label: string, calendar = false)}
  <ul class="task-rows" aria-label={label}>
    {#each items as item (taskKey(item.task))}
      {@const singleDate = calendar && item.kinds.length === 1 ? item.kinds[0] : undefined}
      <TaskCard {taskStatuses} task={item.task} {today} {busy} blocked={blocked.get(item.task)} onstatus={statusTask} onedit={edit} {onopen}
        draggable={Boolean(singleDate) && !busy}
        ondragstart={singleDate ? (event, task) => beginDrag(event, task, singleDate) : undefined} ondragend={endDrag}>
        {#snippet eventLabel()}
          {#if calendar}
            {#each item.kinds as field (field)}
              <!-- svelte-ignore a11y_no_static_element_interactions (The Edit button provides keyboard and touch date editing.) -->
              <span class="date-drag-handle" draggable={!busy} ondragstart={(event) => {
                event.stopPropagation();
                beginDrag(event, item.task, field);
              }}>{taskDateLabels[field]}</span>
            {/each}
          {:else}
            <span>{item.kinds.map((field) => taskDateLabels[field]).join(' · ')}</span>
          {/if}
        {/snippet}
      </TaskCard>
    {/each}
  </ul>
{/snippet}

<div class="task-planner">
  <div class="planner-header">
    <nav aria-label={t('Task views')}>
      {#each views as item (item.id)}
        {@const Icon = item.icon}
        <button type="button" aria-pressed={view === item.id} class="secondary"
          onclick={() => switchView(item.id)}><Icon size={15} /> {item.title}</button>
      {/each}
    </nav>
    <div class="planner-actions">
      <button type="button" class="icon-button" title={t('Refresh task index')} aria-label={t('Refresh task index')}
        disabled={busy} onclick={() => mutate(() => planning.notes.refresh())}><RefreshCw size={16} /></button>
      <button type="button" class="primary" disabled={busy || Boolean(form)} onclick={() => edit()}><Plus size={15} /> {t('Add task')}</button>
    </div>
  </div>
  <div class="planner-filters">
    <input type="search" placeholder={t('Filter tasks')} aria-label={t('Filter tasks')} bind:value={filters.query} oninput={filtersChanged} />
    <select aria-label={t('Filter by task state')} bind:value={filters.status} onchange={filtersChanged}>
      <option value="">{t('All states')}</option>
      {#each taskStatuses as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
    </select>
    <select aria-label={t('Filter by priority')} bind:value={filters.priority} onchange={filtersChanged}>
      <option value="">{t('All priorities')}</option>
      {#each taskPriorities as item (item.id)}<option value={item.id}>{item.label} {t('priority')}</option>{/each}
    </select>
    {#if view !== 'board'}<label><input type="checkbox" bind:checked={filters.showDone} onchange={filtersChanged} /> {t('Show completed')}</label>{/if}
    {#if view === 'inbox'}
      <select aria-label={t('Filter by date')} bind:value={filters.inboxFilter} onchange={filtersChanged}>
        <option value="">{t('All dates')}</option><option value="today">{t('Today')}</option>
        <option value="upcoming">{t('Upcoming')}</option><option value="overdue">{t('Overdue')}</option>
      </select>
      <select aria-label={t('Filter by dependencies')} bind:value={filters.dependencyFilter} onchange={filtersChanged}>
        <option value="">{t('All dependencies')}</option><option value="unblocked">{t('Unblocked')}</option><option value="blocked">{t('Blocked')}</option>
      </select>
    {/if}
    {#if view === 'calendar' || view === 'agenda'}
      <select aria-label={t('Planning dates')} bind:value={filters.dateMode} onchange={filtersChanged}>
        {#each Object.entries(planningDates) as [id, label] (id)}<option value={id}>{label}</option>{/each}
      </select>
    {/if}
  </div>

  <div class="planner-filters" role="group" aria-label={t('Saved planner filters')}>
    {#if savedFilters.length}
      <select class="saved-filter-name" aria-label={t('Saved filters')} value={selectedFilter} onchange={(event) => applyFilter(event.currentTarget.value)}>
        <option value="" disabled>{t('Saved filters')}</option>
        {#each savedFilters as saved (saved.name)}<option value={saved.name}>{saved.name}</option>{/each}
      </select>
    {/if}
    <button type="button" class="secondary" bind:this={saveFilterButton} aria-expanded={namingFilter} onclick={toggleFilterName}>{t('Save current filters')}</button>
    {#if selectedFilter}<button type="button" class="secondary" onclick={removeFilter}>{t('Remove saved filter')}</button>{/if}
    {#if namingFilter}
      <form class="planner-filters" onsubmit={saveFilter}>
        <label>{t('Filter name')} <input class="saved-filter-name" bind:this={filterNameInput} bind:value={filterName} maxlength={maxPlannerFilterName} required /></label>
        <button type="submit" class="primary">{t('Save filter')}</button>
        <button type="button" class="secondary" onclick={toggleFilterName}>{t('Cancel')}</button>
      </form>
    {/if}
  </div>

  {#if form}
    {#key form}
      <TaskForm notes={planning.snapshot.notes} task={form.task} initialDay={form.day} {initialNote} inbox={settings.inbox} {busy} onsubmit={save}
        oncancel={() => { form = undefined; error = ''; }} />
    {/key}
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if feedback}<p class="planner-count" role="status">{feedback}</p>{/if}
  {#if planning.snapshot.indexing}<p class="muted planner-count" role="status">{t('Indexing notes…')}</p>{/if}
  {#if planning.snapshot.skipped}<p class="muted planner-count">{planning.snapshot.skipped === 1 ? t('Index skipped 1 item.') : t('Index skipped {count} items.', { count: planning.snapshot.skipped })}</p>{/if}

  {#if view === 'inbox'}
    <p class="muted planner-count" role="status">{inbox.length === 1 ? t('1 task') : t('{count} tasks', { count: inbox.length })}{overdue ? ' · ' + t('{count} overdue', { count: overdue }) : ''}</p>
    {#if inbox.length}
      {@render taskRows(inbox.slice(0, limit), t('Task inbox'))}
      {#if inbox.length > limit}<button type="button" class="secondary more" onclick={() => limit += pageSize}>{t('Show more tasks')}</button>{/if}
    {:else}<p class="muted">{t('No matching tasks.')}</p>{/if}
  {:else if view === 'board'}
    <div class="kanban" aria-label={t('Task Kanban')}>
      {#each columns as lane (lane.id)}
        <section class="kanban-lane" class:drop-target={boardDrop?.status === lane.id} aria-label={lane.label}
          ondragover={(event) => dragOver(event, lane.id)} ondrop={(event) => drop(event, lane.id)}
          ondragleave={(event) => {
            if (boardDrop?.status === lane.id && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) boardDrop = undefined;
          }}>
          <h3>{lane.label} <small class="muted">{lane.tasks.length}</small></h3>
          <ul class="task-rows" aria-label={t('{lane} tasks', { lane: lane.label })}>
            {#each lane.tasks.slice(0, limit) as task, index (boardKeys.get(task))}
              <TaskCard {taskStatuses} {task} {today} {busy} blocked={blocked.get(task)}
                draggable={!busy && !planning.snapshot.indexing} dropEdge={boardDrop?.target === taskKey(task) ? boardDrop?.edge : undefined}
                onstatus={statusTask} onedit={edit} {onopen} onsavedetails={saveCardDetails}
                ondragstart={beginDrag} ondragend={endDrag}>
                {#snippet boardActions()}
                  <button type="button" class="secondary" aria-label={t('Move up: {title}', { title: task.title })}
                    disabled={busy || planning.snapshot.indexing || index === 0}
                    onclick={() => moveCard(task, { status: lane.id, target: taskKey(lane.tasks[index - 1]), edge: 'before' })}>↑</button>
                  <button type="button" class="secondary" aria-label={t('Move down: {title}', { title: task.title })}
                    disabled={busy || planning.snapshot.indexing || index === lane.tasks.length - 1}
                    onclick={() => moveCard(task, { status: lane.id, target: taskKey(lane.tasks[index + 1]), edge: 'after' })}>↓</button>
                {/snippet}
              </TaskCard>
            {/each}
          </ul>
          {#if lane.tasks.length > limit}<button type="button" class="secondary more" onclick={() => limit += pageSize}>{t('Show more tasks')}</button>{/if}
        </section>
      {/each}
    </div>
  {:else if view === 'calendar'}
    <TaskCalendar {today} {month} selected={day} {events} firstDay={settings.weekStart} onmonth={chooseMonth}
      onselect={(value) => { day = value; limit = pageSize; }} {dropDay}
      ondragover={dragOverDay} ondrop={dropOnDay} ondragleave={(date) => { if (dropDay === date) dropDay = undefined; }} />
    <section aria-label={t('Selected calendar date')}>
      <h3>{readableDay.format(selectedDate)}</h3>
      {#if onjournal}
        <div class="journal-actions" role="group" aria-label={t('Journal notes for selected date')}>
          <button type="button" class="secondary" disabled={busy || Boolean(form)} onclick={() => onjournal?.('daily', selectedDate)}>{t('Open daily note')}</button>
          <button type="button" class="secondary" disabled={busy || Boolean(form)} onclick={() => onjournal?.('weekly', selectedDate)}>{t('Open weekly note')}</button>
        </div>
      {/if}
      {#if selectedEvents.length}
        {@render datedRows(selectedEvents.slice(0, limit), t('Calendar tasks'), true)}
        {#if selectedEvents.length > limit}<button type="button" class="secondary more" onclick={() => limit += pageSize}>{t('Show more tasks')}</button>{/if}
      {:else}<p class="muted">{t('No tasks on this date.')}</p>{/if}
    </section>
  {:else}
    <div class="planner-filters agenda-controls">
      <button type="button" class="icon-button" aria-label={t('Previous agenda range')} onclick={() => shiftAgenda(-agendaLength)}><ChevronLeft size={16} /></button>
      <input type="date" min="0001-01-01" max="9999-12-31" aria-label={t('Agenda start date')} value={agendaStart} onchange={(event) => {
        if (taskDate(event.currentTarget.value)) { agendaStart = event.currentTarget.value; limit = pageSize; }
      }} />
      <button type="button" class="icon-button" aria-label={t('Next agenda range')} onclick={() => shiftAgenda(agendaLength)}><ChevronRight size={16} /></button>
      <button type="button" class="secondary" onclick={() => { agendaStart = today; limit = pageSize; }}>{t('Today')}</button>
      <select aria-label={t('Agenda range')} bind:value={agendaLength} onchange={() => limit = pageSize}>
        {#each agendaRanges as days (days)}<option value={days}>{t('{days} days', { days })}</option>{/each}
      </select>
    </div>
    {#if agendaCount}
      {#each agendaDays.filter((entry) => entry.tasks.length) as entry (templateDate(entry.date))}
        <section aria-label={readableDay.format(entry.date)}>
          <h3>{readableDay.format(entry.date)}</h3>
          {@render datedRows(entry.tasks.slice(0, limit), t('Agenda tasks'))}
        </section>
      {/each}
      {#if agendaDays.some((entry) => entry.tasks.length > limit)}
        <button type="button" class="secondary more" onclick={() => limit += pageSize}>{t('Show more tasks')}</button>
      {/if}
    {:else}<p class="muted">{t('No dated tasks in this range.')}</p>{/if}
  {/if}
</div>

<style>
  .task-planner { display: grid; gap: 9px; padding: 0 15px 16px; min-height: 0; overflow: auto; }
  .planner-header, nav, .planner-filters, .planner-actions, .journal-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .journal-actions { margin-bottom: 6px; }
  .planner-header { justify-content: space-between; }
  nav button[aria-pressed='true'] { background: var(--highlight); color: var(--accent); border-color: var(--accent); }
  .planner-filters input[type='search'] { flex: 1; min-width: min(100%, 160px); }
  .planner-filters label { display: flex; align-items: center; gap: 4px; }
  .saved-filter-name { min-width: 0; max-width: 100%; }
  .planner-count, p, h3 { margin: 0; }
  .planner-count { font-size: .82em; }
  h3 { font-size: .94rem; margin-bottom: 4px; }
  .task-rows { display: grid; gap: 5px; list-style: none; padding: 0; margin: 0; }
  .date-drag-handle { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding-inline: 4px; }
  .date-drag-handle[draggable='true'] { cursor: grab; }
  .kanban { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(190px, 1fr); align-items: start; gap: 8px; overflow-x: auto; }
  .kanban-lane { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 7px; min-height: 110px; min-width: 0; }
  .kanban-lane h3 { display: flex; justify-content: space-between; }
  .drop-target { background: var(--highlight); border-color: var(--accent); }
  .more { justify-self: start; margin-top: 4px; }
</style>
