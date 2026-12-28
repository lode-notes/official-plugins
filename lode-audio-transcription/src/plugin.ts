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
  api.workspace.registerView(view, 'Audio transcript', (element, { signal }) => {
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
  api.commands.register(action, { title: 'Transcribe recording', available: (context) => available(context) || null, run });
  api.menus.register(action, 'attachment', (context) => available(context) ? [{ label: 'Transcribe recording', run }] : []);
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
  title.textContent = name || 'Audio transcript';
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  panel.append(title, status);
  root.replaceChildren(panel);
  if (!files || !name) {
    status.textContent = name ? 'Allow access to project attachments to open this recording.' : 'Choose Transcribe recording on an audio file.';
    return;
  }

  const player = doc.createElement(recordingType(path)?.startsWith('video/') ? 'video' : 'audio');
  player.controls = true;
  player.preload = 'metadata';
  const speed = Number(String(settings()['playback-speed']).replace(/×$/u, ''));
  if ([.75, 1, 1.25, 1.5, 2].includes(speed)) player.defaultPlaybackRate = player.playbackRate = speed;
  player.setAttribute('aria-label', name);
  player.addEventListener('error', () => {
    status.textContent = 'This desktop WebView could not play the recording.';
  }, { signal });
  panel.append(player);
  const button = (label: string) => {
    const node = doc.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.className = 'transcript-action';
    node.hidden = true;
    panel.append(node);
    return node;
  };
  const download = button(`Download Whisper (~${downloadMiB} MiB)`);
  const start = button('Transcribe recording');
  const cancel = button('Cancel');
  const restore = button('Restore original');
  const list = doc.createElement('ol');
  list.setAttribute('aria-label', 'Transcript cues');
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
  saveCue.textContent = 'Save cue';
  const cancelEdit = doc.createElement('button');
  cancelEdit.type = 'button';
  cancelEdit.textContent = 'Cancel edit';
  editor.append(input, saveCue, cancelEdit);

  let active: HTMLButtonElement | undefined;
  let rows: { cue: Cue; item: HTMLLIElement; button: HTMLButtonElement; edit: HTMLButtonElement }[] = [];
  const highlight = () => {
    const now = player.currentTime * 1000;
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
      button.append(time, doc.createTextNode(cue.text));
      button.addEventListener('click', () => { player.currentTime = cue.start / 1000; }, { signal });
      const edit = doc.createElement('button');
      edit.type = 'button';
      edit.textContent = 'Edit cue';
      edit.setAttribute('aria-label', `Edit cue at ${time.textContent}`);
      edit.hidden = !transcript;
      edit.addEventListener('click', () => {
        editing = index;
        input.value = cue.text;
        input.setAttribute('aria-label', `Cue text at ${time.textContent}`);
        item.append(editor);
        updateEditControls();
        input.focus();
      }, { signal });
      row.append(button, edit);
      item.append(row);
      return { cue, item, button, edit };
    });
    list.replaceChildren(...rows.map(({ item }) => item));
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
    transcript = files?.replace && saved.path === `${path}.vtt` ? editableTranscript(source) : undefined;
    editing = undefined;
    const cues = transcript?.cues ?? parseTranscript(source);
    showCues(cues);
    status.textContent = cues.length ? `Transcript: ${saved.path}` : `No readable cues in ${saved.path}.`;
  }
  const openTranscript = async (sidecar: string) => {
    const saved = await files.stat(sidecar);
    const bytes = await files.read(saved, transcriptLimit, signal);
    signal.throwIfAborted();
    showTranscript(saved, new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  };
  async function saveTranscript(source: string, message: string, focusRow: number) {
    if (saving || !files?.replace || !file) return;
    saving = true;
    updateEditControls();
    try {
      const content = new Blob([source], { type: 'text/vtt' });
      if (content.size > transcriptLimit) throw new Error('The corrected transcript and original exceed 4 MiB.');
      if ((await files.stat(path)).stamp !== sourceStamp) throw new Error('The recording changed. Reopen it before editing.');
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
      else void saveTranscript(source, 'Cue correction saved.', editing);
    } catch (error) { report(error); }
  }, { signal });
  restore.addEventListener('click', () => {
    if (transcript && doc.defaultView?.confirm('Restore the original transcript and discard all cue corrections?')) {
      void saveTranscript(transcript.original, 'Original transcript restored.', 0);
    }
  }, { signal });
  const showExisting = async () => {
    // The folder-list API takes a nonempty project-relative path; root files use the attachment index.
    const paths = folder ? (await files.list(folder, signal)).map(({ path }) => path) : files.attachmentPaths?.() ?? [];
    const sidecar = transcriptPath(path, paths);
    if (!sidecar) return false;
    await openTranscript(sidecar);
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
    catch (error) { report(controller.signal.aborted ? 'Canceled.' : error); }
    finally {
      cancelJob = undefined;
      download.disabled = start.disabled = false;
      cancel.hidden = true;
    }
  }
  download.addEventListener('click', () => void startJob(async (live) => {
    status.textContent = 'Preparing the Whisper download…';
    await downloadWhisper(live, (percent) => { status.textContent = `Downloading Whisper… ${percent}%`; });
    live.throwIfAborted();
    status.textContent = 'Whisper is ready to transcribe offline.';
    download.hidden = true;
    start.hidden = false;
  }), { signal });
  start.addEventListener('click', () => void startJob(async (live) => {
    const run = async () => {
      if (await showExisting()) {
        start.hidden = true;
        return;
      }
      live.throwIfAborted();
      status.textContent = 'Preparing audio…';
      const language = languageCodes.get(String(settings()['spoken-language'])) ?? 'auto';
      const cues = await transcribe(recording, language, live, (percent) => { status.textContent = `Transcribing locally… ${percent}%`; });
      if (!cues.length) {
        status.textContent = 'No speech was detected.';
        return;
      }
      const current = await files.stat(path);
      if (current.stamp !== sourceStamp) throw new Error('The recording changed. Reopen it and try again.');
      if (await showExisting()) {
        start.hidden = true;
        return;
      }
      live.throwIfAborted();
      cancel.hidden = true;
      const saved = await files.importFile(folder, new File([toVtt(cues)], `${name}.vtt`, { type: 'text/vtt' }));
      if (signal.aborted) return;
      if (saved === `${path}.vtt`) {
        await openTranscript(saved);
        status.textContent = `Transcript saved: ${saved}`;
      } else if (await showExisting()) {
        status.textContent += ` The new transcript was saved separately as ${saved}.`;
      } else {
        showCues(cues);
        status.textContent = `Transcript saved as ${saved}. Rename it to ${name}.vtt to link it to this recording.`;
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

  status.textContent = 'Opening recording…';
  void (async () => {
    const source = await files.stat(path);
    sourceStamp = source.stamp;
    if (source.size > recordingLimit) throw new Error('Choose a recording no larger than 100 MiB.');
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
    status.textContent = ready ? 'Whisper is ready to transcribe offline.' : 'Download Whisper once to transcribe on this device.';
    download.hidden = ready;
    start.hidden = !ready;
  })().catch(report);
}
