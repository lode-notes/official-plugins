import { t } from './translate.js';
import { pronunciationTarget, readingEdits, suggestReadings } from './pronunciation.js';
import { arabicReadings, arabicTarget } from './arabic.js';

export const opaque = /^(?:Ruby|InlineCode|FencedCode|CodeBlock|(?:Inline|Display)Math|(?:Obsidian(?:Inline|Block))?Comment|(?:HTMLBlock|HTMLTag)|(?:Wiki)?(?:Link|Image)|Autolink|URL|LinkReference|Plugin(?:Inline|Block)|Table|NoteTag|TextAttributeSuffix)$/u;

async function openReview(api, target, japanese) {
  return api.dialogs.open({
    title: t('Review pronunciation'),
    mount(root, { close, signal }) {
      const document = root.ownerDocument;
      const form = document.createElement('form');
      const language = document.createElement('select');
      const languageLabel = document.createElement('label');
      languageLabel.append(t('Reading language'), language);
      const labels = { Arabic: t('Arabic'), Japanese: t('Japanese'), Mandarin: t('Mandarin') };
      for (const name of target.arabic ? ['Arabic'] : target.hasKana ? ['Japanese'] : ['Mandarin', 'Japanese']) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = labels[name];
        language.append(option);
      }
      language.value = target.arabic ? 'Arabic'
        : target.hasKana || api.settings['pronunciation-language'] === 'Japanese' ? 'Japanese' : 'Mandarin';
      const status = document.createElement('p');
      status.setAttribute('role', 'status');
      const fields = document.createElement('div');
      fields.className = 'lode-pronunciation-fields';
      const actions = document.createElement('div');
      actions.className = 'actions';
      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'secondary';
      dismiss.textContent = t('Dismiss');
      dismiss.onclick = () => close();
      const apply = document.createElement('button');
      apply.type = 'submit';
      apply.className = 'primary';
      apply.textContent = t('Accept readings');
      actions.append(dismiss, apply);
      form.append(languageLabel, status, fields, actions);
      root.append(form);

      let request = 0;
      let parts = [];
      let inputs = [];
      const updateAccept = () => { apply.disabled = !inputs.some((input) => input.value.trim()); };
      async function refresh() {
        const current = ++request;
        const selected = language.value;
        inputs = [];
        fields.replaceChildren();
        updateAccept();
        status.textContent = t('Looking up readings…');
        try {
          let suggestions;
          if (selected === 'Arabic') {
            const vocalized = await api.mishkal(target.text);
            suggestions = arabicReadings(target.text, vocalized, api.settings['arabic-reading-format'] !== 'Arabic with vowel marks');
          } else {
            const dictionary = selected === 'Japanese' ? await japanese() : {};
            suggestions = suggestReadings(target.text, selected, dictionary);
          }
          if (signal.aborted || current !== request) return;
          parts = suggestions;
          status.textContent = t('Check the suggestions, or type your own readings. Blank fields are skipped.');
        } catch {
          if (signal.aborted || current !== request) return;
          parts = target.arabic ? arabicReadings(target.text, '', false) : [{ from: 0, text: target.text, reading: '' }];
          status.textContent = target.arabic
            ? t('Mishkal could not look up readings. Check the local setup in the Writing Tools guide, or enter a reading yourself.')
            : t('Could not look up readings. You can enter one yourself.');
        }
        inputs = parts.map(({ text, reading }) => {
          const label = document.createElement('label');
          const input = document.createElement('input');
          input.value = reading;
          input.dir = 'auto';
          input.spellcheck = false;
          input.oninput = updateAccept;
          label.append(text, input);
          fields.append(label);
          return input;
        });
        updateAccept();
      }
      language.onchange = refresh;
      form.onsubmit = (event) => {
        event.preventDefault();
        const changes = readingEdits(parts, inputs.map((input) => input.value), target.from);
        if (changes.length) close(changes);
      };
      void refresh();
    },
  });
}

export function activatePronunciation(api) {
  if (!api.markdown?.parse?.('{字|じ}').tree.toString().includes('(Ruby)')) return;
  const { state: { StateEffect, StateField }, view: { EditorView, ViewPlugin, showTooltip },
    language: { ensureSyntaxTree } } = api.codeMirror;
  const enabled = () => api.settings['pronunciation-prompts'] !== false && !api.signal.aborted;
  const arabicEnabled = () => api.settings['arabic-pronunciation'] === true && typeof api.mishkal === 'function';
  const offer = StateEffect.define();
  let dictionary;
  const japanese = () => dictionary ??= (async () => {
    const bytes = Uint8Array.from(atob(JAPANESE_READINGS), (character) => character.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).json();
  })().catch((error) => { dictionary = undefined; throw error; });
  const controller = ViewPlugin.fromClass(class {
    constructor(view) { this.view = view; }
    update(update) {
      if (!update.docChanged && !update.selectionSet) return;
      clearTimeout(this.timer);
      if (update.transactions.some((tr) => tr.isUserEvent('input.type') || tr.isUserEvent('input.paste'))) this.schedule();
    }
    schedule() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const view = this.view;
        const { state } = view;
        const { head, empty } = state.selection.main;
        if (!enabled() || !view.hasFocus || state.readOnly || view.composing || !empty) return;
        const line = state.doc.lineAt(head);
        const cursor = head - line.from;
        const target = pronunciationTarget(line.text, cursor) ?? (arabicEnabled() ? arabicTarget(line.text, cursor) : undefined);
        if (!target) return;
        target.from += line.from;
        target.to += line.from;
        const opening = state.doc.line(1).text;
        if (/^\uFEFF?---[ \t]*$/u.test(opening)) {
          const prefix = state.sliceDoc(0, 65536);
          const end = /^\uFEFF?---[ \t]*\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\n|$)/mu.exec(prefix);
          if (end && target.from < end[0].length && target.from < api.markdown.parse(end[0]).bodyStart) return;
        }
        const tree = ensureSyntaxTree(state, target.to, 30);
        if (!tree) return;
        let blocked = false;
        tree.iterate({ from: target.from, to: target.to, enter(node) {
          if (node.from < target.to && node.to > target.from && opaque.test(node.name)) {
            blocked = true;
            return false;
          }
        } });
        if (!blocked) view.dispatch({ effects: offer.of(target) });
      }, 650);
    }
    destroy() { clearTimeout(this.timer); }
  }, { eventObservers: { compositionend() { this.schedule(); } } });
  const tooltip = StateField.define({
    create: () => null,
    update(current, tr) {
      for (const effect of tr.effects) if (effect.is(offer)) return effect.value;
      return tr.docChanged || !tr.startState.selection.eq(tr.newSelection) ? null : current;
    },
    provide: (field) => showTooltip.compute([field], (state) => {
      const target = state.field(field);
      if (!target) return null;
      return {
        pos: target.to, above: true,
        create(view) {
          const button = api.document.createElement('button');
          button.type = 'button';
          button.className = 'secondary lode-pronunciation-prompt';
          button.textContent = t('Suggest pronunciation');
          button.setAttribute('aria-haspopup', 'dialog');
          button.onmousedown = (event) => event.preventDefault();
          button.onclick = async () => {
            if (button.disabled || !enabled() || (target.arabic && !arabicEnabled())) return;
            button.disabled = true;
            const original = view.state;
            try {
              const changes = await openReview(api, target, japanese);
              if (!enabled() || (target.arabic && !arabicEnabled()) || !view.plugin(controller) || view.state.doc !== original.doc ||
                view.state.field(field, false) !== target || view.state.readOnly) return;
              view.dispatch({ changes: changes ?? [], effects: offer.of(null), userEvent: 'input.pronunciation' });
              view.focus();
            } finally {
              button.disabled = false;
            }
          };
          return { dom: button };
        },
      };
    }),
  });
  api.addStyle(`
    .lode-pronunciation-fields { display: grid; gap: .5rem; margin-block: .75rem; }
    .lode-pronunciation-fields label { display: grid; grid-template-columns: minmax(4em, auto) 1fr; gap: .5rem; align-items: center; }
    .lode-pronunciation-fields input { min-width: 0; }
  `);
  let stop;
  let previousArabic;
  const sync = () => {
    const arabic = arabicEnabled();
    if (stop && (!enabled() || arabic !== previousArabic)) { stop(); stop = undefined; }
    previousArabic = arabic;
    if (enabled()) stop ??= api.codeMirror.register([controller, tooltip]);
  };
  sync();
  api.onSettingsChange?.(sync);
}
