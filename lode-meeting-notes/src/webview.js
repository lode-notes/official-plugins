import { readCalendar } from './calendar.js';
import { openMeetingNote } from './notes.js';

const maxFileSize = 2 * 1024 * 1024;
const visibleLimit = 200;

function mountCalendar(root, { signal, close }, openNote) {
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
  search.placeholder = 'Title, date, or attendee';
  const picker = make('select');
  const summary = make('p');
  summary.setAttribute('role', 'status');
  const details = make('p');
  details.style.overflowWrap = 'anywhere';
  details.style.whiteSpace = 'pre-line';
  const error = make('p');
  error.setAttribute('role', 'alert');
  const button = make('button', 'Create or open meeting note');
  button.type = 'button';
  root.append(field('Calendar export (.ics)', file), field('Filter events', search),
    field('Event', picker), summary, details, button, error);

  let events = [];
  let visible = [];
  let truncated = false;
  let reading = 0;
  let busy = false;
  const selected = () => visible[picker.selectedIndex];
  const showDetails = () => {
    const event = selected();
    details.textContent = event ? [
      `When: ${event.when}`,
      `Attendees: ${event.attendees.join(', ') || 'None listed'}`,
      `Meeting link: ${event.link ?? 'None listed'}`,
    ].join('\n') : '';
    button.disabled = !event || busy;
  };
  const showEvents = () => {
    const query = search.value.trim().toLowerCase();
    const matches = events.filter((event) => [event.title, event.when, ...event.attendees]
      .some((value) => value.toLowerCase().includes(query)));
    visible = matches.slice(0, visibleLimit);
    picker.replaceChildren(...visible.map((event) => make('option', `${event.when} — ${event.title}`)));
    picker.disabled = !visible.length;
    search.disabled = !events.length;
    summary.textContent = [
      matches.length > visibleLimit ? `Showing the first ${visibleLimit} of ${matches.length} events. Refine the filter.` :
        `${matches.length} ${matches.length === 1 ? 'event' : 'events'} found.`,
      truncated ? 'The recurrence limit was reached; some occurrences are missing.' : '',
    ].filter(Boolean).join(' ');
    showDetails();
  };
  showEvents();
  summary.textContent = 'Choose an iCalendar export to see events.';

  file.addEventListener('change', async () => {
    const current = ++reading;
    events = [];
    truncated = false;
    search.value = '';
    error.textContent = '';
    showEvents();
    const exportFile = file.files[0];
    if (!exportFile) return;
    try {
      if (exportFile.size > maxFileSize) throw new Error('Choose an iCalendar export smaller than 2 MiB.');
      summary.textContent = 'Reading calendar…';
      const text = await exportFile.text();
      if (signal.aborted || current !== reading) return;
      ({ events, truncated } = readCalendar(text.replace(/^\uFEFF/u, '')));
      showEvents();
    } catch (failure) {
      if (!signal.aborted && current === reading) {
        summary.textContent = '';
        error.textContent = `Could not read calendar: ${failure.message ?? failure}`;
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
      await openNote(event, signal);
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
  return api.commands.register('open-meeting-notes', {
    title: 'Open calendar for meeting notes',
    keywords: 'ical ics event agenda',
    async run() {
      const notes = api.notes;
      if (!notes?.open) throw new Error('This version of Lode does not support opening project notes from Meeting Notes.');
      let index;
      const stop = notes.watchIndex((snapshot) => { index = snapshot; });
      try {
        await api.dialogs.open({
          title: 'Meeting Notes',
          mount: (root, context) => mountCalendar(root, context,
            (event, signal) => openMeetingNote(notes, () => index, event, signal, {
              folder: typeof settings['note-folder'] === 'string' ? settings['note-folder'] : undefined,
              includeAttendees: settings['include-attendees'] !== false,
              includeLink: settings['include-meeting-link'] !== false,
              includeActionItems: settings['include-action-items'] !== false,
            })),
        });
      } finally {
        stop();
      }
    },
  });
}
