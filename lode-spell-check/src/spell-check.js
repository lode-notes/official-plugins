import { t } from './translate.js';
import { Hunspell } from 'hunspell-wasm';
import initializeHunspell from 'hunspell-wasm/wasm/hunspell.js';
import { misspellings, parsePersonalWords } from './spelling.js';

const personalWordsKey = 'lode-tools.spell-check.personal-words.v1';

async function decompress(archive) {
  const bytes = Uint8Array.from(atob(archive), (character) => character.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

function spellingExtension(api, { checker, locale }, personalWords) {
  const { state: { Prec }, view: { Decoration, EditorView, ViewPlugin }, language: { syntaxTree } } = api.codeMirror;
  const mark = Decoration.mark({ class: 'lode-spelling-error' });
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
  const isCorrect = (word) => personalWords.has(word.toLowerCase()) || checker.isDisposed || checker.testSpelling(word);
  const decorations = (view, bodyStart) => Decoration.set(
    misspellings(view.state.doc, view.visibleRanges, syntaxTree(view.state), bodyStart, segmenter, isCorrect)
      .map(({ from, to }) => mark.range(from, to)),
  );
  const readBodyStart = (doc) => {
    // Use the host’s frontmatter recognition for the opening block.
    if (!/^\uFEFF?---[ \t]*$/u.test(doc.line(1).text)) return 0;
    const prefix = doc.sliceString(0, 65536);
    const header = /^\uFEFF?---[ \t]*\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\n|$)/mu.exec(prefix);
    return header?.index === 0 ? api.markdown.parse(header[0]).bodyStart : 0;
  };
  const marks = ViewPlugin.fromClass(class {
    constructor(view) {
      this.bodyStart = readBodyStart(view.state.doc);
      this.decorations = decorations(view, this.bodyStart);
    }
    update(update) {
      if (update.docChanged) this.bodyStart = readBodyStart(update.state.doc);
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = decorations(update.view, this.bodyStart);
      }
    }
  }, { decorations: (plugin) => plugin.decorations });
  return [
    Prec.high(EditorView.contentAttributes.of({ spellcheck: 'false' })),
    EditorView.baseTheme({
      '.lode-spelling-error': { textDecoration: 'underline wavy var(--danger, #cf4040)', textUnderlineOffset: '.18em' },
    }),
    marks,
  ];
}

export function activateSpellCheck(api) {
  const window = api.document.defaultView;
  let engine;
  let generation = 0;
  let selected;
  let removeExtension;
  let dictionary;
  let status = '';
  let statusElement;
  let personalWords = readPersonalWords();

  function readPersonalWords() {
    try {
      return parsePersonalWords(window.localStorage.getItem(personalWordsKey) ?? '');
    } catch {
      return new Map();
    }
  }

  function refreshSpelling() {
    if (!dictionary) return;
    removeExtension?.();
    removeExtension = api.codeMirror.register(spellingExtension(api, dictionary, personalWords));
  }

  function showStatus(message) {
    status = message;
    if (statusElement) statusElement.textContent = message;
  }

  function clearDictionary() {
    removeExtension?.();
    removeExtension = undefined;
    dictionary?.checker.dispose();
    dictionary = undefined;
  }

  async function select({ language = 'System default' }) {
    if (language === selected || api.signal.aborted) return;
    selected = language;
    const request = ++generation;
    clearDictionary();
    const data = Object.hasOwn(DICTIONARIES, language) ? DICTIONARIES[language] : undefined;
    if (!data) {
      showStatus(t('Using the system spell checker.'));
      return;
    }

    const dictionaryNames = {
      'English (US)': t('English (US)'),
      'English (UK)': t('English (UK)'),
      Español: t('Español'),
      Français: t('Français'),
    };
    const displayLanguage = dictionaryNames[language] ?? language;
    showStatus(t('Loading {language}…', { language: displayLanguage }));
    try {
      engine ??= decompress(HUNSPELL_WASM).then((wasmBinary) => initializeHunspell({ wasmBinary, locateFile: (file) => file }))
        .catch((error) => { engine = undefined; throw error; });
      const [module, bytes] = await Promise.all([engine, decompress(data.archive)]);
      if (api.signal.aborted || request !== generation) return;
      const [affixes, words] = JSON.parse(new TextDecoder().decode(bytes));
      dictionary = { checker: new Hunspell(module, affixes, words), locale: data.locale };
      refreshSpelling();
      showStatus(t('Checking spelling in {language}.', { language: displayLanguage }));
    } catch {
      if (api.signal.aborted || request !== generation) return;
      clearDictionary();
      selected = undefined;
      showStatus(t('Could not load {language}. Using the system spell checker.', { language: displayLanguage }));
    }
  }

  api.settingsPages.register('dictionary-status', { title: t('Active dictionary'), mount(root, context) {
    const element = root.ownerDocument.createElement('p');
    element.setAttribute('role', 'status');
    element.textContent = status;
    root.append(element);
    statusElement = element;
    const stop = context.onChange(select);
    void select(context.getValues());
    return () => {
      stop();
      if (statusElement === element) statusElement = undefined;
    };
  } });
  api.addStyle(`
    .lode-personal-words { display: grid; gap: 8px; }
    .lode-personal-words label { display: grid; gap: 4px; }
    .lode-personal-words textarea {
      width: 100%;
      resize: vertical;
      padding: 8px 10px;
      background: var(--field);
      border: 1px solid var(--line);
      border-radius: var(--lode-control-radius);
    }
    .lode-personal-words p { margin: 0; }
  `);
  api.settingsPages.register('personal-words', { title: t('Personal word list'), mount(root) {
    const document = root.ownerDocument;
    const form = document.createElement('form');
    form.className = 'lode-personal-words';
    const label = document.createElement('label');
    const field = document.createElement('textarea');
    field.rows = 6;
    field.spellcheck = false;
    field.value = [...personalWords.values()].join('\n');
    label.append(t('Words to accept (one per line)'), field);

    const save = document.createElement('button');
    save.className = 'primary';
    save.type = 'submit';
    save.textContent = t('Save word list');
    const actions = document.createElement('div');
    actions.className = 'actions';
    const result = document.createElement('p');
    result.setAttribute('role', 'status');
    actions.append(save, result);

    form.onsubmit = (event) => {
      event.preventDefault();
      try {
        const words = parsePersonalWords(field.value);
        const value = [...words.values()].join('\n');
        window.localStorage.setItem(personalWordsKey, value);
        personalWords = words;
        field.value = value;
        refreshSpelling();
        result.textContent = t('Word list saved.');
      } catch (error) {
        result.textContent = error instanceof Error ? error.message : t('Could not save the word list.');
      }
    };
    form.append(label, actions);
    root.append(form);
  } });

  window?.addEventListener('storage', (event) => {
    if (event.key !== personalWordsKey && event.key !== null) return;
    personalWords = readPersonalWords();
    refreshSpelling();
  }, { signal: api.signal });
  api.onDispose(clearDictionary);
  void select(api.settings);
}
