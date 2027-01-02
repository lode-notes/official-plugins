import { t } from '../translate.js';

const field = 'calendar-event-key';
const defaultFolder = 'Meeting Notes';
export const escapeMarkdown = (value) => value.replace(/[\\`*_{}\[\]()<>#+.!|&~:$^=-]/gu, '\\$&');

export async function eventKey(event) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(event.identity));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function meetingMarkdown(event, key, { includeAttendees = true, includeLink = true, includeActionItems = true } = {}) {
  const attendees = event.attendees.length ? event.attendees.map((name) => `- ${escapeMarkdown(name)}`) : ['- None listed'];
  const link = event.link?.replace(/[()<>]/gu, encodeURIComponent);
  if (event.provider) {
    return [event.block.text, '', '## Notes', '',
      ...(includeActionItems ? ['', '## Action items', '', '- [ ] ', ''] : [])].join('\n');
  }
  return [
    '---', `${field}: "${key}"`, `meeting-date: ${event.date}`, '---', '',
    `# ${escapeMarkdown(event.title)}`, '',
    `- Date: ${escapeMarkdown(event.when)}`,
    ...(includeLink ? [`- Meeting link: ${link ? `[Join meeting](<${link}>)` : 'None listed'}`] : []), '',
    ...(includeAttendees ? ['## Attendees', '', ...attendees, ''] : []),
    '## Notes', '',
    ...(includeActionItems ? ['', '## Action items', '', '- [ ] ', ''] : []),
  ].join('\n');
}

function matches(source, key) {
  if (source.includes('<!-- lode-calendar ' + key + ' ')) return true;
  const header = source.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u)?.[1];
  return header?.match(/^calendar-event-key:[ \t]*(["']?)([a-f0-9]{64})\1[ \t]*(?:#[^\r\n]*)?\r?$/mu)?.[2] === key;
}

export async function openMeetingNote(notes, getIndex, event, signal, options = {}) {
  const key = await eventKey(event);
  signal.throwIfAborted();
  const index = getIndex();
  const linked = index?.documents.filter(({ source }) => matches(source, key)) ?? [];
  if (linked.length > 1) throw new Error(t('More than one note has this calendar event key.'));
  let target = linked[0]?.path;
  if (!target) {
    const filename = `Meeting ${key.slice(0, 24)}.md`;
    const folder = (options.folder ?? defaultFolder).trim();
    if (folder && folder.split('/').some((part) => !part || /^\.+$|[. ]$|[<>:"\\|?*\x00-\x1f]/u.test(part))) {
      throw new Error(t('Enter a project-relative folder in Meeting Notes settings, using / between folder names.'));
    }
    const path = folder ? `${folder}/${filename}` : filename;
    const originalPath = `${defaultFolder}/${filename}`;
    const matchesAt = (candidate) => notes.read(candidate).then((source) => matches(source, key), () => false);
    // Check the stable path independently of the index, which may lag another window.
    if (await matchesAt(path)) target = path;
    else if (path !== originalPath && await matchesAt(originalPath)) target = originalPath;
    else {
      if (!index || index.indexing) throw new Error(t('Wait for project indexing to finish and try again.'));
      signal.throwIfAborted();
      try {
        target = (await notes.create(path, meetingMarkdown(event, key, options))).path;
      } catch (error) {
        if (!await matchesAt(path)) throw error;
        target = path;
      }
    }
  }
  signal.throwIfAborted();
  if (!await notes.open(target)) throw new Error(t('Could not open the meeting note.'));
}
