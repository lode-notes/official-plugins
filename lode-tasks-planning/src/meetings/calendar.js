import ICAL from 'ical.js';
import { t } from '../translate.js';

const day = 86_400_000;
const cancelled = (event) => String(event.component.getFirstPropertyValue('status')).toUpperCase() === 'CANCELLED';
const clean = (value) => String(value ?? '').replace(/[\s\u0000-\u001f\u007f]+/gu, ' ').trim();

function webUrl(value) {
  try {
    const url = new URL(String(value));
    if (url.protocol === 'https:' || url.protocol === 'http:') return url;
  } catch {
    // Some calendar URLs are plain text or use a non-web scheme.
  }
}

function meetingLink(component) {
  for (const name of ['conference', 'x-google-conference', 'x-ms-olk-teamsmeetingurl', 'x-microsoft-skypeteamsmeetingurl']) {
    for (const property of component.getAllProperties(name)) {
      const url = webUrl(property.getFirstValue());
      if (url) return url.href;
    }
  }
  const location = webUrl(component.getFirstPropertyValue('location'));
  if (location) return location.href;
  const description = String(component.getFirstPropertyValue('description') ?? '');
  for (const match of description.matchAll(/https?:\/\/[^\s<>"']+/giu)) {
    const url = webUrl(match[0].replace(/[).,;]+$/u, ''));
    if (url && /(^|\.)(zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com)$/iu.test(url.hostname)) {
      return url.href;
    }
  }
  return webUrl(component.getFirstPropertyValue('url'))?.href;
}

function occurrenceId(time, component) {
  if (time.isDate) return time.toString();
  const tzid = component.getFirstProperty('recurrence-id')?.getParameter('tzid') ??
    component.getFirstProperty('dtstart')?.getParameter('tzid');
  return time.zone === ICAL.Timezone.localTimezone
    ? `${time}${tzid ? ` ${tzid}` : ''}`
    : time.convertToZone(ICAL.Timezone.utcTimezone).toString();
}

function eventDetails(event, start, recurrence, master = event) {
  const component = event.component;
  const date = start.toString().slice(0, 10);
  const time = start.toString().slice(11, 16);
  const tzid = component.getFirstProperty('dtstart')?.getParameter('tzid') ??
    master.component.getFirstProperty('dtstart')?.getParameter('tzid');
  const zone = tzid ?? (start.zone === ICAL.Timezone.utcTimezone ? 'UTC' : '');
  const attendees = (component.hasProperty('attendee') ? component : master.component)
    .getAllProperties('attendee').map((property) => {
      const address = clean(property.getFirstValue()).replace(/^mailto:/iu, '');
      const name = clean(property.getParameter('cn'));
      return name && address && name !== address ? `${name} (${address})` : name || address;
    }).filter(Boolean);
  return {
    identity: JSON.stringify([event.uid, recurrence ?? null]),
    title: clean(event.summary ?? master.summary) || 'Untitled event',
    date,
    when: start.isDate ? `${date} (all day)` : `${date} ${time}${zone ? ` ${clean(zone)}` : ''}`,
    attendees: [...new Set(attendees)],
    link: meetingLink(component) ?? (master === event ? undefined : meetingLink(master.component)),
  };
}

export function readCalendar(source, now = new Date()) {
  const calendar = new ICAL.Component(ICAL.parse(source));
  if (calendar.name !== 'vcalendar') throw new Error(t('Choose an iCalendar (.ics) export.'));
  const events = new Map();
  const groups = new Map();
  for (const component of calendar.getAllSubcomponents('vevent')) {
    const event = new ICAL.Event(component, { exceptions: [] });
    if (!event.uid) continue;
    const group = groups.get(event.uid) ?? { exceptions: new Map() };
    if (event.isRecurrenceException()) {
      const id = occurrenceId(event.recurrenceId, component);
      if (Number(event.sequence ?? 0) >= Number(group.exceptions.get(id)?.sequence ?? 0)) group.exceptions.set(id, event);
    } else if (!group.master || Number(event.sequence ?? 0) >= Number(group.master.sequence ?? 0)) group.master = event;
    groups.set(event.uid, group);
  }

  const from = new Date(now.getTime() - 30 * day).toISOString().slice(0, 10);
  const until = new Date(now.getTime() + 90 * day).toISOString().slice(0, 10);
  let remaining = 20_000;
  let truncated = false;
  const add = (event, start, recurrence, master) => {
    if (!start || cancelled(event)) return;
    const detail = eventDetails(event, start, recurrence, master);
    events.set(detail.identity, detail);
  };

  for (const { master, exceptions } of groups.values()) {
    if (master && cancelled(master)) continue;
    if (master?.startDate && !master.isRecurring()) add(master, master.startDate);
    if (master?.startDate && master.isRecurring()) {
      const iterator = master.iterator();
      while (remaining > 0) {
        remaining--;
        const occurrence = iterator.next();
        if (!occurrence) break;
        const date = occurrence.toString().slice(0, 10);
        if (date > until) break;
        if (date >= from) {
          const id = occurrenceId(occurrence, master.component);
          if (!exceptions.has(id)) add(master, occurrence, id);
        }
      }
      if (remaining === 0) truncated = true;
    }
    for (const [id, event] of exceptions) {
      add(event, event.startDate, id, master);
    }
  }
  return { events: [...events.values()].sort((a, b) => a.when.localeCompare(b.when) || a.title.localeCompare(b.title)), truncated };
}
