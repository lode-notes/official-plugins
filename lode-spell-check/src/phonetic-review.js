import { opaque } from './pronunciation-editor.js';

const encoder = new TextEncoder();
const escapeRuby = (text) => text.replace(/[\\{}|]/gu, '\\$&');

function annotationTarget(api, { pane, path, view, selection }) {
  if (!api.espeak.canAnnotate || view === 'read' || /[\r\n]/u.test(selection)) return;
  const capture = api.editor.capture?.(pane);
  if (!capture || capture.path !== path || capture.ranges.length !== 1) return;
  const { anchor, head } = capture.ranges[0];
  const from = Math.min(anchor, head);
  const to = Math.max(anchor, head);
  if (capture.markdown.slice(from, to) !== selection) return;
  const { bodyStart, tree } = api.markdown.parse(capture.markdown);
  if (from < bodyStart) return;
  let blocked = false;
  tree.iterate({ from: from - bodyStart, to: to - bodyStart, enter(node) {
    if (node.from >= to - bodyStart || node.to <= from - bodyStart) return false;
    if (opaque.test(node.name) || (node.name.endsWith('Mark') && node.name !== 'EscapeMark')) {
      blocked = true;
      return false;
    }
  } });
  if (!blocked) return { capture, from, to };
}

function showReview(api, context) {
  const selection = context.selection;
  const text = selection.trim();
  const target = annotationTarget(api, context);
  const { settings } = api;
  return api.dialogs.open({
    title: 'Phonetic reading',
    mount(root, { close, signal }) {
      const { ownerDocument: document } = root;
      const voice = document.createElement('input');
      voice.value = settings['espeak-voice'] || 'en-us';
      voice.maxLength = 48;
      voice.spellcheck = false;
      const ipa = document.createElement('textarea');
      ipa.rows = 3;
      ipa.spellcheck = false;
      const status = document.createElement('p');
      status.setAttribute('role', 'status');
      const controls = document.createElement('div');
      controls.className = 'actions';
      const fields = document.createElement('div');
      fields.className = 'lode-pronunciation-fields';
      for (const [label, field] of [['eSpeak NG voice code', voice], ['Phonetic reading (IPA)', ipa]]) {
        const row = document.createElement('label');
        row.append(label, field);
        fields.append(row);
      }
      function button(label, action) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'secondary';
        element.textContent = label;
        element.onclick = action;
        controls.append(element);
        return element;
      }

      const player = document.createElement('audio');
      let url;
      let generation = 0;
      let playerGeneration = 0;
      let ready = false;
      const refreshButton = button('Generate IPA', refresh);
      const play = settings['espeak-playback'] === false ? undefined : button('Play', togglePlayback);
      const copy = button('Copy IPA', async () => {
        try { await document.defaultView.navigator.clipboard.writeText(ipa.value); }
        catch { ipa.select(); status.textContent = 'Use your copy shortcut to copy the selected IPA.'; }
      });
      const insert = target && button('Insert annotation', () => {
        const reading = ipa.value.trim().replace(/\s+/gu, ' ');
        if (!reading) return;
        const annotated = selection.replace(text, () => `{${escapeRuby(text)}|${escapeRuby(reading)}}`);
        if (target.capture.apply([{ from: target.from, to: target.to, insert: annotated }])) close();
        else status.textContent = 'The note or selection changed. Reopen phonetic reading to insert the annotation.';
      });
      button('Close', () => close());
      root.append(fields, status, controls);

      function update() {
        copy.disabled = !ready || !ipa.value.trim();
        if (insert) insert.disabled = copy.disabled;
        if (play) play.disabled = !ready;
      }
      function stop() {
        playerGeneration++;
        player.pause();
        player.removeAttribute('src');
        if (url) URL.revokeObjectURL(url);
        url = undefined;
        if (play) play.textContent = 'Play';
      }
      function request(audio) {
        return api.espeak.run(text, voice.value.trim(), Number(settings['espeak-rate'] ?? 175), audio);
      }
      async function refresh() {
        const current = ++generation;
        stop();
        ready = false;
        ipa.value = '';
        update();
        refreshButton.disabled = true;
        status.textContent = 'Generating IPA…';
        try {
          const bytes = await request(false);
          if (signal.aborted || current !== generation) return;
          ipa.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
          ready = Boolean(ipa.value);
          status.textContent = ready ? 'Check or edit the reading before inserting it.' : 'No phonetic reading was returned.';
        } catch (error) {
          if (!signal.aborted && current === generation) status.textContent = error?.message ?? String(error);
        } finally {
          if (!signal.aborted && current === generation) {
            refreshButton.disabled = false;
            update();
          }
        }
      }
      async function togglePlayback() {
        if (play.textContent === 'Stop') {
          stop();
          status.textContent = 'Playback stopped.';
          return;
        }
        const current = ++playerGeneration;
        play.textContent = 'Stop';
        status.textContent = 'Preparing playback…';
        try {
          const bytes = await request(true);
          if (signal.aborted || current !== playerGeneration) return;
          url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
          player.src = url;
          await player.play();
          if (!signal.aborted && current === playerGeneration) status.textContent = 'Playing selection.';
        } catch (error) {
          if (signal.aborted || current !== playerGeneration) return;
          stop();
          status.textContent = error?.message ?? String(error);
        }
      }
      player.onended = () => { stop(); status.textContent = 'Playback finished.'; };
      voice.onchange = refresh;
      ipa.oninput = update;
      signal.addEventListener('abort', stop, { once: true });
      void refresh();
    },
  });
}

export function activatePhoneticReview(api) {
  if (!api.espeak) return;
  api.commands.register('phonetic-reading', {
    title: 'Show phonetic reading',
    keywords: 'IPA pronunciation eSpeak speak listen',
    available({ selection }) {
      if (api.settings['espeak-enabled'] !== true) return null;
      if (!selection.trim()) return 'Select text to review its pronunciation.';
      return encoder.encode(selection.trim()).length <= 1024 || 'Select a shorter passage.';
    },
    async run(context) { await showReview(api, context); },
  });
  api.onSettingsChange?.(() => api.commands.invalidate());
}
