import { eventKey, escapeMarkdown } from './notes.js';
import { t } from '../translate.js';

export const providers = { google: 'Google', outlook: 'Outlook' };

export function normalize(provider, item, calendar) {
  const google = provider === 'google';
  const allDay = google ? Boolean(item.start.date) : item.isAllDay;
  const time = (value) => {
    if (allDay) return (value.date ?? value.dateTime).slice(0, 10);
    const needsUTC = !google && !/(?:Z|[+-]\d\d:\d\d)$/iu.test(value.dateTime);
    return new Date(value.dateTime + (needsUTC ? 'Z' : '')).toISOString();
  };
  const start = time(item.start);
  const end = time(item.end);
  const link = google ? item.hangoutLink : item.onlineMeeting?.joinUrl;
  return {
    provider, id: item.id, calendar,
    series: item.recurringEventId ?? item.seriesMasterId,
    zone: item.start.timeZone,
    identity: JSON.stringify(!calendar || calendar.primary ? [provider, item.id] : [provider, calendar.id, item.id]),
    etag: item.etag ?? item['@odata.etag'], start, end, allDay,
    title: item.summary ?? item.subject ?? '(Untitled)',
    location: (google ? item.location : item.location?.displayName) ?? '',
    cancelled: item.status === 'cancelled' || item.isCancelled === true,
    date: start.slice(0, 10),
    when: allDay ? start : new Date(start).toLocaleString(),
    attendees: (item.attendees ?? []).map(person => google
      ? person.displayName || person.email : person.emailAddress?.name || person.emailAddress?.address).filter(Boolean),
    link: /^https:\/\/[^\s<>]+$/iu.test(link) ? link : undefined,
  };
}

export function eventBody(provider, title, location, start, end) {
  if (!title.trim() || !(start < end)) throw new Error(t('Enter a title and an end time after the start.'));
  if (provider === 'google') return {
    summary: title, location, start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() },
  };
  const utc = date => ({ dateTime: date.toISOString().slice(0, -1), timeZone: 'UTC' });
  return { subject: title, location: { displayName: location }, start: utc(start), end: utc(end) };
}

export async function section(event, settings) {
  const key = await eventKey(event);
  const clean = value => escapeMarkdown(value.replace(/[\r\n]+/gu, ' '));
  const body = [
    '### ' + clean(event.title),
    event.cancelled ? '**Cancelled**' : '',
    '- ' + clean(event.start + ' → ' + event.end),
    event.location && '- ' + clean(event.location),
    settings['include-attendees'] !== false && event.attendees.length && '- ' + clean(event.attendees.join(', ')),
    settings['include-meeting-link'] !== false && event.link && '- [Join meeting](<' + event.link + '>)',
  ].filter(Boolean).join('\n');
  const digest = await eventKey({ identity: body });
  const marker = '<!-- lode-calendar ' + key + ' ';
  return { marker, text: marker + digest + ' -->\n' + body + '\n<!-- /lode-calendar -->' };
}

export async function updateSection(source, block, remove = false) {
  const index = source.indexOf(block.marker);
  if (index < 0) return remove ? source : source + '\n\n' + block.text + '\n';
  const tail = source.slice(index + block.marker.length);
  const match = /^([a-f0-9]{64}) -->\r?\n([\s\S]*?)\r?\n<!-- \/lode-calendar -->/u.exec(tail);
  if (!match || source.lastIndexOf(block.marker) !== index ||
      await eventKey({ identity: match[2].replaceAll('\r\n', '\n') }) !== match[1]) {
    throw new Error(t('Meeting details were edited. Review the linked section first.'));
  }
  return source.slice(0, index) + (remove ? '' : block.text) + tail.slice(match[0].length);
}

export function cache(project, provider, value) {
  if (!project) return;
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('lode-meeting-notes-v1', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('events');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction('events', value === undefined ? 'readonly' : 'readwrite');
      const store = transaction.objectStore('events');
      const key = [project, provider];
      const request = value === undefined ? store.get(key) :
        value === null ? store.delete(key) : store.put(value, key);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      db.close();
    };
  });
}

export function liveCalendar(api, getSettings, storage = cache) {
  const calendars = new Map();
  const listeners = new Set();
  let range;
  let pending;
  const ready = Promise.all(Object.keys(providers).map(async provider => {
    try {
      const saved = await storage(api.project, provider);
      if (!saved || !await api.secrets.get(provider)) return;
      calendars.set(provider, saved.calendars);
      events.set(provider, await prepare(saved.items));
      lastError = 'Showing saved calendar events.';
    } catch { lastError = 'Could not restore saved calendar events.'; }
  }));
  const events = new Map();
  let running = false;
  let disposed = false;
  let index;
  let stop;
  let lastError = '';
  async function request(provider, action) {
    const refresh = action.kind === 'connect' ? undefined : await api.secrets.get(provider);
    if (!refresh && action.kind !== 'connect') {
      if (action.kind === 'list') return null;
      throw new Error(t('Connect the calendar first.'));
    }
    const result = await api.calendar({ provider, refresh, ...action });
    if (refresh !== result.refresh) await api.secrets.set(provider, result.refresh);
    if (result.failure) throw new Error(t(result.failure));
    return result.data;
  }
  const blockFor = event => section(event, getSettings());
  async function prepare(items) {
    return Promise.all(items.map(async event => ({ ...event, block: await blockFor(event) })));
  }
  async function pages(provider, action) {
    const items = [];
    let page;
    do {
      const data = await request(provider, { ...action, page });
      items.push(...(data.items ?? data.value));
      page = data.nextPageToken || data['@odata.nextLink'];
    } while (page && !disposed);
    return items;
  }
  async function refreshEvents(provider) {
    if (!await api.secrets.get(provider)) {
      events.delete(provider);
      calendars.delete(provider);
      return;
    }
    const list = (await pages(provider, { kind: 'calendars' })).map(entry => ({
      id: entry.id, name: entry.summaryOverride || entry.summary || entry.name,
      primary: entry.primary || entry.isDefaultCalendar,
      writable: entry.canEdit ?? ['owner', 'writer'].includes(entry.accessRole),
    }));
    const window = range ?? {
      start: new Date(Date.now() - 7 * 86400000).toISOString(),
      end: new Date(Date.now() + 30 * 86400000).toISOString(),
    };
    const raw = [];
    const stale = new Set();
    for (const calendar of list) {
      if (disposed) return;
      try {
        const records = await pages(provider, { kind: 'list', calendar: calendar.id, ...window });
        raw.push(...records.map(item => normalize(provider, item, calendar)));
      } catch (error) {
        stale.add(calendar.id);
        lastError = calendar.name + ' · ' + error.message;
        for (const { block, ...event } of events.get(provider) ?? []) {
          if (event.calendar.id === calendar.id) raw.push({ ...event, calendar });
        }
      }
    }
    if (disposed) return;
    const items = await prepare(raw);
    if (disposed) return;
    calendars.set(provider, list);
    events.set(provider, items);
    try { await storage(api.project, provider, { calendars: list, items: raw }); }
    catch { lastError = 'Could not save events for offline use.'; }
    if (disposed || getSettings()['update-linked'] === false) return;
    stop ??= api.notes.watchIndex(snapshot => { index = snapshot; });
    if (!index || index.indexing) return;
    const linked = index.documents.filter(doc => doc.source.includes('<!-- lode-calendar '));
    for (const event of items) {
      if (!linked.length || disposed) break;
      if (stale.has(event.calendar.id)) continue;
      for (const doc of linked) {
        if (!doc.source.includes(event.block.marker)) continue;
        if (disposed || getSettings()['update-linked'] === false) return;
        try {
          const before = await api.notes.read(doc.path);
          const block = await blockFor(event);
          if (!before.includes(block.marker)) continue;
          const after = await updateSection(before, block);
          if (after !== before && !disposed && getSettings()['update-linked'] !== false) await api.notes.merge(doc.path, previous => {
            if (disposed || getSettings()['update-linked'] === false) return previous;
            if (previous !== before) throw new Error(t('Note changed during refresh.'));
            return after;
          });
        } catch (error) { lastError = doc.path + ' — ' + String(error.message ?? error); }
      }
    }
  }
  async function run(provider, action, window = range) {
    await ready;
    if (disposed) return;
    if (running && !action) {
      pending = window;
      return;
    }
    if (running) throw new Error(t('Calendar refresh in progress. Try again shortly.'));
    running = true;
    range = window;
    lastError = '';
    try {
      if (action?.kind === 'disconnect' || action?.kind === 'connect') {
        await storage(api.project, provider, null);
        if (action.kind === 'disconnect') await api.secrets.remove(provider);
        else await request(provider, action);
        events.delete(provider);
        calendars.delete(provider);
        if (action.kind === 'disconnect') return;
      } else if (action?.kind === 'master') {
        const item = await request(provider, action);
        return normalize(provider, item, calendars.get(provider).find(c => c.id === action.calendar));
      } else if (action) await request(provider, action);
      for (const name of provider ? [provider] : Object.keys(providers)) {
        if (disposed) break;
        try { await refreshEvents(name); }
        catch (error) { lastError = String(error.message ?? error); }
      }
    } finally {
      running = false;
      listeners.forEach(render => render());
      if (pending) {
        const next = pending;
        pending = undefined;
        await run(undefined, undefined, next);
      }
    }
  }
  const tick = () => {
    if (!running && getSettings()['auto-refresh'] !== false) void run();
  };
  const timer = setInterval(tick, 300000);
  api.onDispose(() => { disposed = true; listeners.clear(); clearInterval(timer); stop?.(); });
  tick();
  return { run, ready, blockFor, calendars: provider => calendars.get(provider) ?? [],
    subscribe(render, signal) {
      listeners.add(render);
      signal.addEventListener('abort', () => listeners.delete(render));
    },
    connected: async provider => Boolean(await api.secrets.get(provider)), events: () => [...events.values()].flat().sort((a,b) => a.start.localeCompare(b.start)),
    error: () => lastError };
}
