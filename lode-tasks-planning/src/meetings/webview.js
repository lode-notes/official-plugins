import { t } from '../translate';
import { liveCalendar, providers, eventBody, updateSection } from './live.js';
import { readCalendar } from './calendar.js';
import { openMeetingNote } from './notes.js';

const maxFileSize = 2 * 1024 * 1024;
const local = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);
const dayKey = date => local(date).slice(0,10);
const addDays = (date, count) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);

export function period(mode, date) {
  const start = addDays(date, 0);
  if (mode === 'Month') start.setDate(1);
  if (mode === 'Month' || mode === 'Week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  if (mode === 'Agenda') start.setDate(start.getDate() - 7);
  const count = { Day: 1, Week: 7, Month: 42, Agenda: 38 }[mode];
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

export function occurs(event, date) {
  if (!event.provider) return event.date === dayKey(date);
  if (event.allDay) return event.start <= dayKey(date) && event.end > dayKey(date);
  return new Date(event.start) < addDays(date, 1) && new Date(event.end) > date;
}

function mountCalendar(root, { signal, close }, openNote, live, notes, getIndex, path) {
  const make = (tag, text) => {
    const element = root.ownerDocument.createElement(tag);
    if (text) element.textContent = text;
    return element;
  };
  const field = (title, input) => {
    const label = make('label', title);
    label.style.display = 'block';
    label.style.marginBottom = '0.75rem';
    input.style.display = 'block';
    input.style.maxWidth = '100%';
    label.append(input);
    return label;
  };
  const file = make('input');
  file.type = 'file';
  file.accept = '.ics,text/calendar';
  file.setAttribute('autofocus', '');
  const search = make('input');
  search.type = 'search';
  search.placeholder = t('Title, date, or attendee');
  const picker = make('select');
  const summary = make('p');
  summary.setAttribute('role', 'status');
  const details = make('p');
  details.style.overflowWrap = 'anywhere';
  details.style.whiteSpace = 'pre-line';
  const error = make('p');
  error.setAttribute('role', 'alert');
  const button = make('button', t('Create or open meeting note'));
  button.type = 'button';
  root.append(field(t('Calendar export (.ics)'), file), field(t('Filter events'), search),
    field(t('Event'), picker), summary, details, button, error);

  let events = [];
  let visible = [];
  let truncated = false;
  let reading = 0;
  let busy = false;
  const selected = () => visible[picker.selectedIndex];
  const actions = make('div');
  const controls = make('div');
  const editor = make('div');
  root.prepend(controls, editor);
  root.append(actions);
  const action = (parent, label, run) => {
    const control = make('button', label);
    control.type = 'button';
    control.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      control.disabled = true;
      error.textContent = '';
      try { await run(); }
      catch (failure) { error.textContent = String(failure.message ?? failure); }
      finally { busy = false; control.disabled = false; showDetails(); }
    });
    parent.append(control);
  };
  const toolbar = make('div');
  const mode = make('select');
  for (const [value, label] of [['Agenda', t('Agenda')], ['Day', t('Day')], ['Week', t('Week')], ['Month', t('Month')]]) {
    const option = make('option', label);
    option.value = value;
    mode.append(option);
  }
  const focus = make('input');
  focus.type = 'date';
  focus.value = dayKey(new Date());
  const source = make('select');
  const grid = make('div');
  grid.style.cssText = 'display:grid;gap:4px;overflow:auto;max-height:42vh;margin-bottom:12px';
  toolbar.append(field(t('Calendar'), source), field(t('View'), mode), field(t('Date'), focus));
  picker.parentElement.before(toolbar, grid);
  const days = () => period(mode.value, new Date(focus.value + 'T00:00'));
  function sources() {
    const previous = source.value;
    const all = make('option', t('All calendars'));
    all.value = '';
    source.replaceChildren(all);
    for (const [provider, label] of Object.entries(providers)) {
      for (const calendar of live?.calendars(provider) ?? []) {
        const option = make('option', label + ' · ' + calendar.name);
        option.value = JSON.stringify([provider, calendar.id]);
        source.append(option);
      }
    }
    source.value = previous;
    if (source.selectedIndex < 0) source.selectedIndex = 0;
    source.parentElement.hidden = source.options.length < 2 || Boolean(file.value);
  }
  let onlyLinked = false;
  const load = async (provider, request) => {
    if (request?.kind === 'connect' || request?.kind === 'disconnect') editor.replaceChildren();
    onlyLinked = false;
    const current = ++reading;
    summary.textContent = request?.kind === 'connect' ? t('Finish signing in in your browser…') : t('Refreshing…');
    const dates = days();
    try {
      await live.run(provider, request, {
        start: dates[0].toISOString(), end: addDays(dates.at(-1), 1).toISOString(),
      });
    }
    finally {
      if (!signal.aborted && current === reading) {
        events = live.events();
        truncated = false;
        file.value = '';
        sources();
        showEvents();
        error.textContent = live.error();
      }
    }
  };
  function editEvent(provider, event, series = false) {
    editor.replaceChildren();
    const input = (label, value, type = 'text') => {
      const element = make('input');
      element.type = type;
      element.value = value;
      editor.append(field(label, element));
      return element;
    };
    const destination = make('select');
    for (const calendar of live.calendars(provider).filter(c => c.writable)) {
      const option = make('option', calendar.name);
      option.value = calendar.id;
      option.selected = event ? event.calendar.id === calendar.id : source.value === JSON.stringify([provider, calendar.id]);
      destination.append(option);
    }
    if (!destination.options.length) throw new Error(t('Refresh or connect a writable calendar first.'));
    destination.disabled = Boolean(event);
    editor.append(field(t('Calendar'), destination));
    if (series) editor.append(make('p', t('Changes apply to the entire series. Times refer to its first event.')));
    const title = input(t('Event title'), event?.title ?? '');
    const location = input(t('Location'), event?.location ?? '');
    const initial = new Date(focus.value + 'T09:00');
    const startValue = event?.allDay ? event.start : local(event ? new Date(event.start) : initial);
    const endValue = event?.allDay ? event.end : local(event ? new Date(event.end) : new Date(initial.getTime() + 3600000));
    const start = input(event?.allDay ? t('Start date') : t('Start (local time)'), startValue, event?.allDay ? 'date' : 'datetime-local');
    const end = input(event?.allDay ? t('End date (exclusive)') : t('End (local time)'), endValue, event?.allDay ? 'date' : 'datetime-local');
    action(editor, series ? t('Save entire series') : event ? t('Save event changes') : t('Create event'), async () => {
      if (!await live.connected(provider)) throw new Error(t('Connect the calendar first.'));
      const body = eventBody(provider, title.value, location.value, new Date(start.value), new Date(end.value));
      if (event && start.value === startValue && end.value === endValue) {
        delete body.start;
        delete body.end;
      } else if (event?.allDay && provider === 'google') {
        body.start = { date: start.value };
        body.end = { date: end.value };
      } else if (series && provider === 'google') {
        body.start.timeZone = body.end.timeZone = event.zone || 'UTC';
      }
      await load(provider, { calendar: destination.value, kind: event ? 'edit' : 'create', id: event?.id, etag: event?.etag, body });
      editor.replaceChildren();
    });
    action(editor, t('Cancel'), () => editor.replaceChildren());
  }
  const showDetails = () => {
    actions.replaceChildren();
    button.hidden = false;
    const event = selected();
    details.textContent = event ? [
      t('When: {when}', { when: event.when }),
      t('Attendees: {attendees}', { attendees: event.attendees.join(', ') || t('None listed') }),
      t('Meeting link: {link}', { link: event.link ?? t('None listed') }),
    ].join('\n') : '';
    button.disabled = !event || busy;
    if (!event?.provider) return;
    const linked = getIndex()?.documents.filter(doc => doc.source.includes(event.block.marker)) ?? [];
    button.hidden = linked.length > 0;
    for (const doc of linked) action(actions, t('Open {path}', { path: doc.path }), async () => {
      if (await notes.open(doc.path)) close();
    });
    if (path?.endsWith('.md')) {
      const remove = linked.some(doc => doc.path === path);
      action(actions, remove ? t('Unlink {path}', { path }) : t('Link {path}', { path }), async () => {
        const source = await notes.read(path);
        const next = await updateSection(source, await live.blockFor(event), remove);
        signal.throwIfAborted();
        await notes.update(path, source, next);
        close();
      });
    }
    if (event.cancelled || !event.calendar.writable) return;
    if (event.etag) action(actions, event.series ? t('Edit occurrence') : t('Edit event'), () => editEvent(event.provider, event));
    if (event.series) action(actions, t('Edit entire series'), async () => {
      const master = await live.run(event.provider, { kind: 'master', calendar: event.calendar.id, id: event.series });
      if (!master.etag) throw new Error(t('Series unavailable for editing.'));
      editEvent(event.provider, master, true);
    });
  };
  const showEvents = () => {
    const query = search.value.trim().toLowerCase();
    const note = onlyLinked ? getIndex()?.documents.find(doc => doc.path === path) : undefined;
    const dates = days();
    const previous = selected()?.identity;
    const matches = events
      .filter(event => !event.provider || !source.value || source.value === JSON.stringify([event.provider, event.calendar.id]))
      .filter(event => mode.value === 'Agenda' || dates.some(date => occurs(event, date)))
      .filter(event => !onlyLinked || (event.block && note?.source.includes(event.block.marker)))
      .filter((event) => [event.title, event.when, ...event.attendees]
      .some((value) => value.toLowerCase().includes(query)));
    visible = matches;
    grid.replaceChildren();
    grid.style.gridTemplateColumns = mode.value === 'Day' ? '1fr' : 'repeat(7,minmax(92px,1fr))';
    if (mode.value !== 'Agenda') for (const date of dates) {
      const cell = make('div');
      cell.style.cssText = 'min-height:64px;padding:4px;border:1px solid currentColor;border-radius:5px';
      const heading = make('strong', date.toLocaleDateString(undefined, { weekday:'short', day:'numeric', month:'short' }));
      cell.append(heading);
      visible.forEach((event, index) => {
        if (!occurs(event, date)) return;
        const time = event.provider && !event.allDay ? local(new Date(event.start)).slice(11) + ' ' : '';
        const entry = make('button', time + event.title);
        entry.style.cssText = 'display:block;width:100%;white-space:normal;overflow-wrap:anywhere;text-align:left';
        entry.title = event.when + ' ' + (event.calendar?.name ?? '');
        entry.addEventListener('click', () => {
          picker.selectedIndex = index;
          if (mode.value !== 'Month' || date.getMonth() === dates[15].getMonth()) focus.value = dayKey(date);
          showDetails();
        });
        cell.append(entry);
      });
      grid.append(cell);
    }
    picker.replaceChildren(...visible.map((event) => make('option', `${event.provider ? providers[event.provider] + ' · ' : ''}${event.when} — ${event.title}`)));
    picker.selectedIndex = Math.max(0, visible.findIndex(event => event.identity === previous));
    picker.disabled = !visible.length;
    search.disabled = !events.length;
    summary.textContent = [

      matches.length === 1 ? t('1 event found.') : t('{count} events found.', { count: matches.length }),
      truncated ? t('The recurrence limit was reached; some occurrences are missing.') : '',
    ].filter(Boolean).join(' ');
    showDetails();
  };
  async function navigate(step = 0) {
    if (!focus.value) focus.value = dayKey(new Date());
    const date = new Date(focus.value + 'T00:00');
    if (step && mode.value === 'Month') date.setMonth(date.getMonth() + step, 1);
    else date.setDate(date.getDate() + step * days().length);
    focus.value = dayKey(date);
    showEvents();
    if (live && !file.value) await load();
  }
  action(toolbar, t('Previous'), () => navigate(-1));
  action(toolbar, t('Today'), () => {
    focus.value = dayKey(new Date());
    return navigate();
  });
  action(toolbar, t('Next'), () => navigate(1));
  for (const control of [mode, focus]) control.addEventListener('change', () => {
    navigate().catch(failure => { error.textContent = failure.message; });
  });
  source.addEventListener('change', showEvents);
  sources();
  showEvents();
  summary.textContent = t('Choose an iCalendar export to see events.');

  if (live) {
    for (const [provider, name] of Object.entries(providers)) {
      const row = make('div');
      controls.append(row);
      action(row, t('Connect {name}', { name }), () => load(provider, { kind: 'connect' }));
      action(row, t('New {name} event', { name }), () => editEvent(provider));
      action(row, t('Disconnect {name}', { name }), () => load(provider, { kind: 'disconnect' }));
    }
    action(controls, t('Refresh calendars'), () => load());
    if (path?.endsWith('.md')) {
      action(controls, t('Events linked to this note'), () => {
        file.value = '';
        sources();
        source.value = '';
        mode.value = 'Agenda';
        onlyLinked = true;
        events = live.events();
        search.value = '';
        showEvents();
      });
    }
    const render = () => {
      if (signal.aborted || file.value) return;
      events = live.events();
      sources();
      showEvents();
      error.textContent = live.error();
    };
    live.subscribe(render, signal);
    live.ready.then(render);
  } else {
    controls.textContent = t('Live calendars require a compatible official build, network access and device credentials.');
  }

  file.addEventListener('change', async () => {
    onlyLinked = false;
    sources();
    const current = ++reading;
    events = [];
    truncated = false;
    search.value = '';
    error.textContent = '';
    showEvents();
    const exportFile = file.files[0];
    if (!exportFile) return;
    try {
      if (exportFile.size > maxFileSize) throw new Error(t('Choose an iCalendar export smaller than 2 MiB.'));
      summary.textContent = t('Reading calendar…');
      const text = await exportFile.text();
      if (signal.aborted || current !== reading) return;
      ({ events, truncated } = readCalendar(text.replace(/^\uFEFF/u, '')));
      showEvents();
    } catch (failure) {
      if (!signal.aborted && current === reading) {
        summary.textContent = '';
        error.textContent = t('Could not read calendar: {reason}', { reason: failure.message ?? failure });
      }
    }
  });
  search.addEventListener('input', showEvents);
  picker.addEventListener('change', showDetails);
  button.addEventListener('click', async () => {
    const event = selected();
    if (!event || busy) return;
    busy = true;
    error.textContent = '';
    showDetails();
    try {
      await openNote(event.provider ? { ...event, block: await live.blockFor(event) } : event, signal);
      if (!signal.aborted) close();
    } catch (failure) {
      if (!signal.aborted) error.textContent = failure.message ?? String(failure);
    } finally {
      busy = false;
      if (!signal.aborted) showDetails();
    }
  });
}

export function activate(api) {
  let settings = api.settings ?? {};
  api.onSettingsChange?.((values) => { settings = values; });
  const live = api.calendar && api.secrets ? liveCalendar(api, () => settings) : null;
  return api.commands.register('open-meeting-notes', {
    title: t('Open calendar for meeting notes'),
    keywords: 'ical ics event agenda',
    async run({ path } = {}) {
      const notes = api.notes;
      if (!notes?.open) throw new Error(t('This version of Lode does not support opening project notes from Meeting Notes.'));
      let index;
      const stop = notes.watchIndex((snapshot) => { index = snapshot; });
      try {
        await api.dialogs.open({
          title: t('Meeting Notes'),
          mount: (root, context) => mountCalendar(root, context,
            (event, signal) => openMeetingNote(notes, () => index, event, signal, {
              folder: typeof settings['note-folder'] === 'string' ? settings['note-folder'] : undefined,
              includeAttendees: settings['include-attendees'] !== false,
              includeLink: settings['include-meeting-link'] !== false,
              includeActionItems: settings['include-action-items'] !== false,
            }), live, notes, () => index, path),
        });
      } finally {
        stop();
      }
    },
  });
}
