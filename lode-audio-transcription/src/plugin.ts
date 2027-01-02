import { t } from './translate.js';
import type { PluginActionContext, PluginProjectFile, PluginProjectFiles, PluginSettings, TrustedPluginContextV15 } from '@lode/plugin-sdk';
import { correctCue, editableTranscript, parseTranscript, recordingType, timestamp, toVtt, transcriptPath, type Cue } from './transcript';
import { downloadMiB, downloadWhisper, transcribe, whisperInstalled } from './whisper';

const view = 'audio-transcript';
const action = 'transcribe-recording';
const recordingLimit = 100 * 1024 * 1024;
const transcriptLimit = 4 * 1024 * 1024;
const languageCodes = new Map([
  ['Arabic', 'ar'], ['Chinese', 'zh'], ['Dutch', 'nl'], ['English', 'en'],
  ['French', 'fr'], ['German', 'de'], ['Hindi', 'hi'], ['Italian', 'it'],
  ['Japanese', 'ja'], ['Korean', 'ko'], ['Polish', 'pl'], ['Portuguese', 'pt'],
  ['Russian', 'ru'], ['Spanish', 'es'], ['Turkish', 'tr'], ['Ukrainian', 'uk'],
]);

export function activate(api: TrustedPluginContextV15) {
  if (api.platform !== 'desktop') return;
  let selected = '';
  const viewers = new Set<(path: string) => void>();
  api.addStyle(`
    .lode-audio-transcript { padding: 1rem; max-width: 50rem; margin: auto; }
    .lode-audio-transcript audio, .lode-audio-transcript video { display: block; width: 100%; max-height: 45vh; margin-block: .75rem; }
    .lode-audio-transcript ol { padding: 0; list-style: none; }
    .lode-audio-transcript .transcript-row { display: flex; align-items: start; gap: .5rem; }
    .lode-audio-transcript .transcript-seek { flex: 1; display: flex; gap: 1rem; text-align: start; white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; padding: .4rem; }
    .lode-audio-transcript form { display: flex; gap: .5rem; margin-block: .25rem .5rem; }
    .lode-audio-transcript form input { flex: 1; min-width: 0; }
    .lode-audio-transcript button[aria-current="true"] { background: var(--accent-soft, Highlight); color: var(--text, HighlightText); outline: 1px solid currentColor; }
    .lode-audio-transcript .transcript-action { margin-inline-end: .5rem; }
  `);
  api.workspace.registerView(view, t('Audio transcript'), (element, { signal }) => {
    let mounted: AbortController | undefined;
    const show = (path: string) => {
      mounted?.abort();
      mounted = new AbortController();
      mountRecording(element, api.projectFiles, api.project, path, AbortSignal.any([signal, api.signal, mounted.signal]), () => api.settings);
    };
    viewers.add(show);
    show(selected);
    return () => {
      viewers.delete(show);
      mounted?.abort();
    };
  });
  const available = ({ kind, path }: PluginActionContext) => kind === 'attachment' && Boolean(path && recordingType(path));
  const run = async ({ path, pane }: PluginActionContext) => {
    if (!path || !recordingType(path)) return;
    if (selected !== path) {
      selected = path;
      for (const show of viewers) show(path);
    }
    await api.workspace.openView(view, pane);
  };
  api.commands.register(action, { title: t('Transcribe recording'), available: (context) => available(context) || null, run });
  api.menus.register(action, 'attachment', (context) => available(context) ? [{ label: t('Transcribe recording'), run }] : []);
}

function mountRecording(root: HTMLElement, files: PluginProjectFiles | undefined, project: string, path: string,
  signal: AbortSignal, settings: () => PluginSettings) {
  const doc = root.ownerDocument;
  const panel = doc.createElement('section');
  panel.className = 'lode-audio-transcript';
  const title = doc.createElement('h2');
  const slash = path.lastIndexOf('/');
  const folder = path.slice(0, Math.max(0, slash));
  const name = path.slice(slash + 1);
  title.textContent = name || t('Audio transcript');
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  panel.append(title, status);
  root.replaceChildren(panel);
  if (!files || !name) {
    status.textContent = name ? t('Allow access to project attachments to open this recording.') : t('Choose Transcribe recording on an audio file.');
    return;
  }

  const player = doc.createElement(recordingType(path)?.startsWith('video/') ? 'video' : 'audio');
  player.controls = true;
  player.preload = 'metadata';
  const speed = Number(String(settings()['playback-speed']).replace(/×$/u, ''));
  if ([.75, 1, 1.25, 1.5, 2].includes(speed)) player.defaultPlaybackRate = player.playbackRate = speed;
  player.setAttribute('aria-label', name);
  // Media errors can arrive after a save or download and must not hide its status.
  const playbackError = doc.createElement('p');
  playbackError.setAttribute('role', 'alert');
  playbackError.hidden = true;
  player.addEventListener('error', () => {
    playbackError.textContent = t('This desktop WebView could not play the recording.');
    playbackError.hidden = false;
  }, { signal });
  panel.append(player, playbackError);
  const button = (label: string) => {
    const node = doc.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.className = 'transcript-action';
    node.hidden = true;
    panel.append(node);
    return node;
  };
  const download = button(t('Download Whisper (~{size} MiB)', { size: downloadMiB }));
  const start = button(t('Transcribe recording'));
  const cancel = button(t('Cancel'));
  const restore = button(t('Restore original'));
  const list = doc.createElement('ol');
  list.setAttribute('aria-label', t('Transcript cues'));
  panel.append(list);

  const report = (error: unknown) => {
    if (!signal.aborted) status.textContent = error instanceof Error ? error.message : String(error);
  };
  let file: PluginProjectFile | undefined;
  let transcript: ReturnType<typeof editableTranscript>;
  let sourceStamp: string;
  let editing: number | undefined;
  let saving = false;
  const editor = doc.createElement('form');
  const input = doc.createElement('input');
  const saveCue = doc.createElement('button');
  saveCue.type = 'submit';
  saveCue.textContent = t('Save cue');
  const cancelEdit = doc.createElement('button');
  cancelEdit.type = 'button';
  cancelEdit.textContent = t('Cancel edit');
  editor.append(input, saveCue, cancelEdit);

  let active: HTMLButtonElement | undefined;
  let rows: { cue: Cue; item: HTMLLIElement; button: HTMLButtonElement; label: Text; edit: HTMLButtonElement }[] = [];
  const highlight = () => {
    // Seeking to 1.001 seconds can otherwise land at 1000.9999999999999 ms.
    const now = Math.round(player.currentTime * 1000);
    const next = rows.findLast(({ cue }) => cue.start <= now && now < cue.end)?.button;
    if (next === active) return;
    active?.removeAttribute('aria-current');
    next?.setAttribute('aria-current', 'true');
    active = next;
  };
  player.addEventListener('timeupdate', highlight, { signal });
  player.addEventListener('seeked', highlight, { signal });
  function showCues(cues: Cue[]) {
    rows = cues.map((cue, index) => {
      const item = doc.createElement('li');
      const row = doc.createElement('div');
      row.className = 'transcript-row';
      const button = doc.createElement('button');
      const time = doc.createElement('span');
      button.type = 'button';
      button.className = 'transcript-seek';
      time.textContent = timestamp(cue.start);
      const label = doc.createTextNode(cue.text);
      button.append(time, label);
      button.addEventListener('click', () => { player.currentTime = cue.start / 1000; }, { signal });
      const edit = doc.createElement('button');
      edit.type = 'button';
      edit.textContent = t('Edit cue');
      edit.setAttribute('aria-label', t('Edit cue at {time}', { time: time.textContent }));
      edit.hidden = !transcript;
      edit.addEventListener('click', () => {
        editing = index;
        input.value = label.data;
        input.setAttribute('aria-label', t('Cue text at {time}', { time: time.textContent }));
        item.append(editor);
        updateEditControls();
        input.focus();
      }, { signal });
      row.append(button, edit);
      item.append(row);
      return { cue, item, button, label, edit };
    });
    const fragment = doc.createDocumentFragment();
    for (const { item } of rows) fragment.append(item);
    list.replaceChildren(fragment);
    updateEditControls();
    highlight();
  }
  function updateEditControls() {
    restore.hidden = !transcript || transcript.current === transcript.original;
    restore.disabled = saving || editing !== undefined;
    for (const { edit } of rows) edit.disabled = restore.disabled;
    input.disabled = saveCue.disabled = cancelEdit.disabled = saving;
  }
  function showTranscript(saved: PluginProjectFile, source: string) {
    file = saved;
    const previous = transcript;
    transcript = files?.replace && saved.path === `${path}.vtt` ? editableTranscript(source) : undefined;
    editing = undefined;
    editor.remove();
    // Corrections and restores preserve cue order and timing. Keep the player,
    // highlighted row and event listeners in place even for long recordings.
    if (previous && transcript) {
      for (const [index, cue] of transcript.cues.entries()) {
        const row = rows[index];
        if (row.label.data !== cue.text) row.label.data = cue.text;
      }
      return;
    }
    const cues = transcript?.cues ?? parseTranscript(source);
    showCues(cues);
    status.textContent = cues.length
      ? t('Transcript: {path}', { path: saved.path })
      : t('No readable cues in {path}.', { path: saved.path });
  }
  const openTranscript = async (sidecar: string, live = signal) => {
    const saved = await files.stat(sidecar);
    live.throwIfAborted();
    const bytes = await files.read(saved, transcriptLimit, live);
    live.throwIfAborted();
    showTranscript(saved, new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  };
  async function saveTranscript(source: string, message: string, focusRow: number) {
    if (saving || !files?.replace || !file) return;
    saving = true;
    updateEditControls();
    try {
      const content = new Blob([source], { type: 'text/vtt' });
      if (content.size > transcriptLimit) throw new Error(t('The corrected transcript and original exceed 4 MiB.'));
      if ((await files.stat(path)).stamp !== sourceStamp) throw new Error(t('The recording changed. Reopen it before editing.'));
      const saved = await files.replace(file, content, signal);
      signal.throwIfAborted();
      showTranscript(saved, source);
      status.textContent = message;
    } catch (error) { report(error); }
    finally {
      saving = false;
      updateEditControls();
      if (!signal.aborted) {
        if (editing !== undefined) input.focus();
        else rows[focusRow]?.edit.focus();
      }
    }
  }
  function closeEditor(index: number) {
    editing = undefined;
    editor.remove();
    updateEditControls();
    rows[index].edit.focus();
  }
  cancelEdit.addEventListener('click', () => {
    if (editing !== undefined) closeEditor(editing);
  }, { signal });
  editor.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!transcript || editing === undefined || saving) return;
    try {
      const source = correctCue(transcript, editing, input.value);
      if (source === undefined) closeEditor(editing);
      else void saveTranscript(source, t('Cue correction saved.'), editing);
    } catch (error) { report(error); }
  }, { signal });
  restore.addEventListener('click', () => {
    if (transcript && doc.defaultView?.confirm(t('Restore the original transcript and discard all cue corrections?'))) {
      void saveTranscript(transcript.original, t('Original transcript restored.'), 0);
    }
  }, { signal });
  const showExisting = async (live = signal) => {
    // The folder-list API takes a nonempty project-relative path; root files use the attachment index.
    const paths = folder ? (await files.list(folder, live)).map(({ path }) => path) : files.attachmentPaths?.() ?? [];
    live.throwIfAborted();
    const sidecar = transcriptPath(path, paths);
    if (!sidecar) return false;
    await openTranscript(sidecar, live);
    return true;
  };
  let recording: Blob;
  let cancelJob: AbortController | undefined;
  cancel.addEventListener('click', () => cancelJob?.abort(), { signal });
  async function startJob(work: (live: AbortSignal) => Promise<void>) {
    if (cancelJob) return;
    const controller = cancelJob = new AbortController();
    const live = AbortSignal.any([signal, controller.signal]);
    download.disabled = start.disabled = true;
    cancel.hidden = false;
    try { await work(live); }
    catch (error) { report(controller.signal.aborted ? t('Canceled.') : error); }
    finally {
      cancelJob = undefined;
      download.disabled = start.disabled = false;
      cancel.hidden = true;
    }
  }
  download.addEventListener('click', () => void startJob(async (live) => {
    status.textContent = t('Preparing the Whisper download…');
    await downloadWhisper(live, (percent) => { status.textContent = t('Downloading Whisper… {percent}%', { percent }); });
    live.throwIfAborted();
    status.textContent = t('Whisper is ready to transcribe offline.');
    download.hidden = true;
    start.hidden = false;
  }), { signal });
  start.addEventListener('click', () => void startJob(async (live) => {
    const run = async () => {
      if (await showExisting(live)) {
        start.hidden = true;
        return;
      }
      live.throwIfAborted();
      status.textContent = t('Preparing audio…');
      const language = languageCodes.get(String(settings()['spoken-language'])) ?? 'auto';
      const cues = await transcribe(recording, language, live, (percent) => {
        status.textContent = t('Transcribing locally… {percent}%', { percent });
      });
      if (!cues.length) {
        status.textContent = t('No speech was detected.');
        return;
      }
      const current = await files.stat(path);
      if (current.stamp !== sourceStamp) throw new Error(t('The recording changed. Reopen it and try again.'));
      if (await showExisting(live)) {
        start.hidden = true;
        return;
      }
      live.throwIfAborted();
      cancel.hidden = true;
      const saved = await files.importFile(folder, new File([toVtt(cues)], `${name}.vtt`, { type: 'text/vtt' }));
      if (signal.aborted) return;
      if (saved === `${path}.vtt`) {
        await openTranscript(saved);
        status.textContent = t('Transcript saved: {path}', { path: saved });
      } else if (await showExisting()) {
        status.append(' ', t('The new transcript was saved separately as {path}.', { path: saved }));
      } else {
        showCues(cues);
        status.textContent = t('Transcript saved as {path}. Rename it to {filename} to link it to this recording.', {
          path: saved, filename: `${name}.vtt`,
        });
      }
      start.hidden = true;
    };
    const lock = `lode-audio-transcript:${project}:${path.normalize('NFC').toLowerCase()}`;
    try {
      if (navigator.locks) await navigator.locks.request(lock, { signal: live }, run);
      else await run();
    } catch (error) {
      if (!live.aborted && !await whisperInstalled().catch(() => true)) {
        start.hidden = true;
        download.hidden = false;
      }
      throw error;
    }
  }), { signal });

  status.textContent = t('Opening recording…');
  void (async () => {
    const source = await files.stat(path);
    sourceStamp = source.stamp;
    if (source.size > recordingLimit) throw new Error(t('Choose a recording no larger than 100 MiB.'));
    const bytes = await files.read(source, recordingLimit, signal);
    signal.throwIfAborted();
    recording = new Blob([bytes], { type: recordingType(path) });
    const url = URL.createObjectURL(recording);
    signal.addEventListener('abort', () => {
      player.removeAttribute('src');
      player.load();
      URL.revokeObjectURL(url);
    }, { once: true });
    player.src = url;
    if (await showExisting()) return;
    const ready = await whisperInstalled();
    signal.throwIfAborted();
    status.textContent = ready ? t('Whisper is ready to transcribe offline.') : t('Download Whisper once to transcribe on this device.');
    download.hidden = ready;
    start.hidden = !ready;
  })().catch(report);
}
