import assert from 'node:assert/strict';
import test from 'node:test';
import { readCalendar } from '../src/meetings/calendar.js';
import { eventKey, meetingMarkdown, openMeetingNote } from '../src/meetings/notes.js';

const exported = (...lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR', ''].join('\r\n');
const vevent = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const today = new Date('2026-12-27T12:00:00Z');
const [event] = readCalendar(exported(...vevent(
  'UID:planning@example.test', 'DTSTART;TZID=America/New_York:20261228T090000',
  'SUMMARY:Design <Review>\\, part one', 'ATTENDEE;CN="Lee, Jo":mailto:jo@example.test',
  'ATTENDEE:mailto:alex@example.test', 'DESCRIPTION:Join https://meet.google.com/abc-defg-',
  ' hij\\nBring notes.', 'URL:https://calendar.example.test/events/planning',
)), today).events;

test('reads escaped and folded fields and creates editable Markdown', async () => {
  assert.equal(event.title, 'Design <Review>, part one');
  assert.equal(event.when, '2026-12-28 09:00 America/New_York');
  assert.deepEqual(event.attendees, ['Lee, Jo (jo@example.test)', 'alex@example.test']);
  assert.equal(event.link, 'https://meet.google.com/abc-defg-hij');
  const note = meetingMarkdown(event, await eventKey(event));
  assert.match(note, /meeting-date: 2026-12-28/);
  assert.match(note, /# Design \\<Review\\>, part one/);
  assert.ok(note.includes('[Join meeting](<https://meet.google.com/abc-defg-hij>)'));
  assert.ok(note.includes('## Action items\n\n- [ ] '));
});

test('ignores non-web links and handles all-day events and missing details', async () => {
  const { events } = readCalendar(exported(...vevent(
    'UID:all-day', 'DTSTART;VALUE=DATE:20261229', 'URL:javascript:alert(1)',
  )), today);
  assert.equal(events[0].when, '2026-12-29 (all day)');
  assert.equal(events[0].link, undefined);
  assert.match(meetingMarkdown(events[0], await eventKey(events[0])), /Meeting link: None listed/);
  assert.throws(() => readCalendar('not a calendar'));
});

test('distinguishes recurring occurrences and preserves the original ID on rescheduling', async () => {
  const master = vevent('UID:weekly', 'DTSTART:20261201T150000Z', 'SUMMARY:Weekly',
    'RRULE:FREQ=WEEKLY;COUNT=4', 'EXDATE:20261208T150000Z', 'ATTENDEE:mailto:alex@example.test');
  const original = readCalendar(exported(...master), today).events;
  const updated = readCalendar(exported(...master, ...vevent(
    'UID:weekly', 'RECURRENCE-ID:20261215T150000Z', 'DTSTART:20261217T160000Z', 'SUMMARY:Moved review',
  ), ...vevent('UID:weekly', 'RECURRENCE-ID:20261222T150000Z', 'STATUS:CANCELLED')), today).events;
  assert.deepEqual(updated.map(({ date }) => date), ['2026-12-01', '2026-12-17']);
  assert.deepEqual(updated[1].attendees, ['alex@example.test']);
  assert.equal(await eventKey(updated[1]), await eventKey(original[1]));
  assert.notEqual(await eventKey(updated[1]), await eventKey(updated[0]));
});

function fixture() {
  const files = new Map();
  const opened = [];
  const notes = {
    async read(path) {
      if (!files.has(path)) throw new Error('Not found');
      return files.get(path);
    },
    async create(path, source) {
      if (files.has(path)) throw new Error('Already exists');
      files.set(path, source);
      return { path };
    },
    async open(path) {
      opened.push(path);
      return files.has(path);
    },
  };
  const index = () => ({ documents: [...files].map(([path, source]) => ({ path, source })), indexing: false });
  return { files, notes, opened, index };
}

test('reopens a moved note and preserves edits when an updated export changes the title and time', async () => {
  const { files, notes, opened, index } = fixture();
  const { signal } = new AbortController();
  await openMeetingNote(notes, index, event, signal);
  const initial = opened[0];
  const moved = 'Archive/Design review.md';
  const edited = `${files.get(initial)}\nMy meeting notes.\n`;
  files.delete(initial);
  files.set(moved, edited);
  const [updated] = readCalendar(exported(...vevent(
    'UID:planning@example.test', 'DTSTART:20261229T120000Z', 'SUMMARY:Rescheduled',
  )), today).events;
  await openMeetingNote(notes, index, updated, signal);
  assert.deepEqual([...files], [[moved, edited]]);
  assert.deepEqual(opened, [initial, moved]);
});

test('concurrent creation converges to one note with a stale index', async () => {
  const { files, notes, opened } = fixture();
  const { signal } = new AbortController();
  const open = () => openMeetingNote(notes, () => ({ documents: [], indexing: false }), event, signal);
  await Promise.all([open(), open()]);
  assert.equal(files.size, 1);
  assert.deepEqual(opened, [opened[0], opened[0]]);
});

test('folder and template preferences apply only to new notes', async () => {
  const { files, notes, opened, index } = fixture();
  const { signal } = new AbortController();
  await assert.rejects(openMeetingNote(notes, index, event, signal, { folder: '../Outside' }), /project-relative folder/);
  assert.equal(files.size, 0);

  await openMeetingNote(notes, index, event, signal, {
    folder: 'Work/Meetings', includeAttendees: false, includeLink: false, includeActionItems: false,
  });
  const path = opened[0];
  assert.match(path, /^Work\/Meetings\/Meeting .+\.md$/u);
  const source = files.get(path);
  assert.match(source, /calendar-event-key:/u);
  assert.match(source, /## Notes/u);
  assert.doesNotMatch(source, /Attendees|Meeting link|Action items/u);

  await openMeetingNote(notes, index, event, signal, { folder: '' });
  assert.deepEqual(opened, [path, path]);
  assert.deepEqual([...files], [[path, source]]);
});

test('denied grants and unrelated filename conflicts leave files untouched', async () => {
  const { files, notes, opened, index } = fixture();
  const { signal } = new AbortController();
  await openMeetingNote(notes, index, event, signal);
  files.set(opened[0], '# Unrelated note');
  await assert.rejects(openMeetingNote(notes, index, event, signal), /Already exists/);
  assert.equal(files.get(opened[0]), '# Unrelated note');
  const denied = { ...notes, read: async () => { throw new Error('Read denied'); },
    create: async () => { throw new Error('Write denied'); } };
  await assert.rejects(openMeetingNote(denied, index, event, signal), /Write denied/);
  assert.equal(opened.length, 1);
});
