import test from 'node:test';
import assert from 'node:assert/strict';
import { eventBody, liveCalendar, normalize, section, updateSection } from './src/live.js';

const meeting = { id: 'a', summary: 'First', start: { dateTime: '2026-10-21T09:00:00-04:00' },
  end: { dateTime: '2026-10-21T10:00:00-04:00' }, attendees: [], etag: '1' };

test('provider formats, calendar links, and write validation', async () => {
  const event = normalize('google', meeting);
  const body = eventBody('outlook', 'Test', '', new Date(event.start), new Date(event.end));
  assert.equal(body.start.dateTime, '2026-10-21T13:00:00.000');
  assert.equal(normalize('outlook', { ...body, id: 'a' }).start, event.start);
  assert.throws(() => eventBody('google', 'Title', '', new Date(event.end), new Date(event.start)));
  const block = await section(event, {});
  const original = '# Private notes';
  const linked = await updateSection(original, block);
  const changed = await section({ ...event, title: 'Moved' }, {});
  assert.match(await updateSection(linked, changed), /Moved/);
  assert.equal((await updateSection(linked, block, true)).trim(), original);
  await assert.rejects(updateSection(linked.replace('First', 'Manual'), changed), /edited/);
});

test('refresh rotates credentials, preserves personal text and handles denied writes', async () => {
  const block = await section(normalize('google', meeting), {});
  const doc = { path: 'renamed.md', source: block.text + '\nPersonal notes' };
  let saved = 'refresh';
  let dispose;
  let denied = true;
  const live = liveCalendar({
    secrets: { get: async name => name === 'google' ? saved : null, set: async (_, value) => { saved = value; } },
    calendar: async action => action.kind === 'calendars' ? { refresh: saved, data: { items: [{ id: 'main', primary: true }] } } : ({ refresh: 'rotated', data: { items: [{ ...meeting, summary: 'Next' }] } }),
    onDispose: fn => { dispose = fn; },
    notes: {
      read: async () => doc.source,
      watchIndex(fn) { fn({ documents: [doc] }); return () => {}; },
      merge: async (_, transform) => {
        if (denied) throw new Error('Denied');
        doc.source = transform(doc.source);
      },
    },
  }, () => ({ 'auto-refresh': false }));
  try {
    await live.run();
    assert.match(live.error(), /Denied/);
    assert.equal(saved, 'rotated');
    assert.match(doc.source, /First/);
    denied = false;
    await live.run();
    assert.match(doc.source, /Next[\s\S]*Personal notes$/);
  } finally { dispose(); }
});
