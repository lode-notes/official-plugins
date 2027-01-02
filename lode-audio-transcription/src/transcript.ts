import { t } from './translate.js';

export interface Cue {
  start: number;
  end: number;
  text: string;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ' };

export function timestamp(milliseconds: number) {
  const pad = (value: number, width = 2) => String(value).padStart(width, '0');
  return `${pad(Math.floor(milliseconds / 3600000))}:${pad(Math.floor(milliseconds / 60000) % 60)}:${pad(Math.floor(milliseconds / 1000) % 60)}.${pad(milliseconds % 1000, 3)}`;
}

export function toVtt(cues: readonly Cue[]) {
  const blocks = cues.map(({ start, end, text }) => {
    const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `${timestamp(start)} --> ${timestamp(end)}\n${escaped.replace(/\s+/gu, ' ').trim()}`;
  });
  return ['WEBVTT', ...blocks].join('\n\n') + '\n';
}

function cueTime(value: string) {
  const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/u.exec(value);
  if (!match) return NaN;
  const [, hours = '0', minutes, seconds, milliseconds] = match;
  return Number(hours) * 3600000 + Number(minutes) * 60000 + Number(seconds) * 1000 + Number(milliseconds);
}

export function parseTranscript(source: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of source.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').split(/\n[ \t]*\n/u)) {
    const lines = block.trim().split('\n');
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/u.test(lines[0])) continue;
    const index = lines[0].includes('-->') ? 0 : 1;
    const times = /^(\S+)\s+-->\s+(\S+)(?:\s|$)/u.exec(lines[index] ?? '');
    if (!times) continue;
    const start = cueTime(times[1]);
    const end = cueTime(times[2]);
    const text = lines.slice(index + 1).join('\n')
      .replace(/<\/?(?:[bius]|c|v|lang|ruby|rt|font)(?:[ .][^<>]*)?>/giu, '')
      .replace(/&(amp|lt|gt|nbsp);/gu, (_, entity: string) => entities[entity])
      .trim();
    if (text && Number.isSafeInteger(start) && Number.isSafeInteger(end) && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

const originalNote = '\nNOTE Lode transcript original v1\n';

export function editableTranscript(source: string) {
  // A cue can itself say "NOTE Lode transcript original v1".
  const marker = source.indexOf('\n' + originalNote);
  const current = marker < 0 ? source : source.slice(0, marker + 1);
  const cues = parseTranscript(current);
  // The playback parser also accepts richer formats that cannot be saved losslessly.
  if (!cues.length || toVtt(cues) !== current) return;
  let original = current;
  if (marker >= 0) {
    try {
      const saved: unknown = JSON.parse(source.slice(marker + 1 + originalNote.length));
      if (typeof saved !== 'string') return;
      original = saved;
    } catch { return; }
    const originals = parseTranscript(original);
    if (toVtt(originals) !== original || originals.length !== cues.length ||
      originals.some(({ start, end }, index) => start !== cues[index].start || end !== cues[index].end)) return;
  }
  return { cues, current, original };
}

export function correctCue(transcript: NonNullable<ReturnType<typeof editableTranscript>>, index: number, text: string) {
  text = text.replace(/\s+/gu, ' ').trim();
  if (!text || text.includes('\0')) throw new Error(t('Enter valid text for this cue.'));
  const current = toVtt(transcript.cues.map((cue, row) => row === index ? { ...cue, text } : cue));
  if (current === transcript.current) return;
  if (current === transcript.original) return current;
  // A WebVTT NOTE cannot contain a literal timing arrow or blank line.
  return current + originalNote + JSON.stringify(transcript.original).replaceAll('>', '\\u003e') + '\n';
}

export function recordingType(path: string) {
  const extension = path.split('.').at(-1)?.toLowerCase();
  switch (extension) {
    case 'webm': return /^Recording-\d{4}(?:-\d{2}){5}-[\da-f-]{36}\.webm$/i.test(path.split('/').at(-1)!)
      ? 'audio/webm' : 'video/webm';
    case 'm4a': return 'audio/mp4';
    case 'ogg': case 'oga': return 'audio/ogg';
    case 'opus': return 'audio/ogg; codecs=opus';
    case 'wav': return 'audio/wav';
    case 'mp3': return 'audio/mpeg';
    case 'flac': return 'audio/flac';
    case 'mp4': return 'video/mp4';
  }
}

export function transcriptPath(recording: string, paths: readonly string[]) {
  const key = (path: string) => path.normalize('NFC').toLowerCase();
  const stem = (path: string) => path.slice(0, path.lastIndexOf('.'));
  const find = (base: string) => {
    for (const extension of ['.vtt', '.srt']) {
      const target = base + extension;
      if (paths.includes(target)) return target;
      const matches = paths.filter((path) => key(path) === key(target));
      if (matches.length === 1) return matches[0];
    }
  };
  const exact = find(recording);
  if (exact) return exact;
  const sameStem = paths.filter((path) => recordingType(path) && key(stem(path)) === key(stem(recording)));
  if (sameStem.length === 1) return find(stem(recording));
}
