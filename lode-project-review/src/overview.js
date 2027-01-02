import { t } from './translate.js';
import { localDay } from './findings.js';

export function editDays(changes, weeks, today = new Date()) {
  const counts = new Map();
  let undated = 0;
  for (const { operation, recordedAt } of changes) {
    if (operation !== 'modify') continue;
    if (!Number.isFinite(recordedAt)) { undated++; continue; }
    const key = localDay(new Date(recordedAt));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const days = [];
  const date = new Date(today);
  date.setHours(12, 0, 0, 0);
  const length = (weeks - 1) * 7 + (today.getDay() + 6) % 7 + 1;
  date.setDate(date.getDate() - length + 1);
  for (let i = 0; i < length; i++) {
    days.push({ date: new Date(date), count: counts.get(localDay(date)) ?? 0 });
    date.setDate(date.getDate() + 1);
  }
  return { days, undated };
}

export function mostEdited(notes, changes) {
  const counts = new Map();
  for (const { operation, path, previousPath } of changes) {
    if (operation === 'move') {
      counts.set(path, counts.get(previousPath) ?? 0);
      counts.delete(previousPath);
    } else if (operation === 'modify') counts.set(path, (counts.get(path) ?? 0) + 1);
    else if (operation !== 'restore') counts.delete(path);
  }
  return notes.filter(({path}) => counts.get(path)).map(({path}) => [path, counts.get(path)])
    .sort(([a,x],[b,y]) => y - x || a.localeCompare(b));
}

export async function attachmentTotal(files, includeSize, signal) {
  let paths;
  try { paths = files.attachmentPaths(); } catch { return t('Attachment access unavailable'); }
  const count = t('{count} attachments', { count: paths.length });
  if (!includeSize || !paths.length) return count;
  let bytes = 0, missing = 0;
  for (let i = 0; i < paths.length; i += 4) {
    if (signal.aborted) return count;
    const results = await Promise.allSettled(paths.slice(i, i + 4).map(async path => files.stat(path)));
    for (const result of results) {
      if (result.status === 'fulfilled') bytes += result.value.size;
      else missing++;
    }
  }
  const power = Math.min(4, Math.floor(Math.log2(Math.max(bytes, 1)) / 10));
  return count + ' · ' + Number((bytes / 1024 ** power).toFixed(2)) + ' ' + ['B','KiB','MiB','GiB','TiB'][power]
    + (missing ? ' ' + t('({count} sizes unavailable)', { count: missing }) : '');
}
