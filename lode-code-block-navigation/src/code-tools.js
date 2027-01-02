import { t } from './translate.js';
export function registerCodeTools(api, navigation) {
  const { codeMirror, document, signal } = api;
  const { codeFences, state: { EditorSelection, StateEffect, StateField },
    view: { Decoration, EditorView, showPanel, ViewPlugin, WidgetType },
    language: { foldEffect, foldedRanges, foldService, syntaxTree, unfoldEffect } } = codeMirror;
  const toggleOutline = StateEffect.define();
  const outlineOpen = StateField.define({
    create: () => false,
    update: (open, transaction) => transaction.effects.some((effect) => effect.is(toggleOutline)) ? !open : open,
  });

  function activeEditor(path) {
    const note = document.querySelector('[data-lode-part="note-pane"][data-active] [data-lode-part="note"]:not([hidden])');
    if (!note || note.dataset.notePath !== path) return;
    const editor = note.querySelector('[data-lode-part="editor-pane"] .cm-editor');
    const view = editor && EditorView.findFromDOM(editor);
    if (view && view.state.field(outlineOpen, false) !== undefined) return view;
  }

  function symbols(fence) {
    return navigation.inspect(fence.language, fence.source)?.symbols() ?? [];
  }

  function noteSymbols(state) {
    const entries = [];
    for (const fence of codeFences(state, 0, state.doc.length, 100)) {
      const parents = [];
      for (const item of symbols(fence)) {
        while (parents.length && item.outer.to > parents.at(-1).outer.to) parents.pop();
        const position = fence.documentOffset(item.outer.from);
        entries.push({ ...item, position, line: state.doc.lineAt(position).number,
          depth: parents.length, scope: parents.map(({ name }) => name).join(' › ') });
        parents.push(item);
      }
    }
    return entries;
  }

  function jumpTo(view, position) {
    const effects = [];
    foldedRanges(view.state).between(position, position, (from, to) => {
      if (from <= position && position < to) effects.push(unfoldEffect.of({ from, to }));
    });
    view.dispatch({ selection: { anchor: position }, effects, scrollIntoView: true });
    view.focus();
  }

  function button(label, run) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', run);
    return element;
  }

  function toggle(view) {
    view.dispatch({ effects: toggleOutline.of(null) });
  }

  function outlinePanel(view) {
    const dom = document.createElement('section');
    dom.className = 'lode-code-outline';
    dom.setAttribute('aria-label', t('Code outline'));
    const header = document.createElement('div');
    header.className = 'lode-code-outline-header';
    const label = document.createElement('strong');
    label.textContent = t('Code outline');
    header.append(label, button(t('Close'), () => { toggle(view); view.focus(); }));
    const list = document.createElement('ul');
    dom.append(header, list);
    function render() {
      const entries = noteSymbols(view.state);
      const items = document.createDocumentFragment();
      for (const { name, line, kind, position, depth } of entries) {
        const li = document.createElement('li');
        li.style.paddingInlineStart = Math.min(depth, 12) + 'em';
        const item = button(name, () => jumpTo(view, position));
        const detail = document.createElement('span');
        detail.textContent = kind === 'function' ? t('function · line {line}', { line }) : t('class · line {line}', { line });
        item.append(detail);
        li.append(item);
        items.append(li);
      }
      if (!entries.length) {
        const empty = document.createElement('li');
        empty.textContent = t('No functions or classes in supported code blocks.');
        items.append(empty);
      }
      list.replaceChildren(items);
    }
    render();
    return { dom, top: true, update(update) {
      if (update.docChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) render();
    } };
  }

  function breadcrumbs(view) {
    const dom = document.createElement('nav');
    dom.className = 'lode-code-breadcrumbs';
    dom.setAttribute('aria-label', t('Code breadcrumbs'));
    let signature;
    function render() {
      const { state } = view;
      const head = state.selection.main.head;
      const fence = codeFences(state, head, head)[0];
      const cursor = fence?.sourceOffset(head);
      const scope = cursor === undefined ? [] : symbols(fence)
        .filter(({ outer }) => outer.from <= cursor && cursor < outer.to)
        .map(({ name, outer }) => ({ name, position: fence.documentOffset(outer.from) }));
      const next = JSON.stringify(scope);
      if (signature === next) return;
      signature = next;
      dom.hidden = !scope.length;
      dom.replaceChildren(...scope.flatMap(({ name, position }, index) => {
        const crumb = button(name, () => jumpTo(view, position));
        if (!index) return [crumb];
        const separator = document.createElement('span');
        separator.textContent = '›';
        separator.setAttribute('aria-hidden', 'true');
        return [separator, crumb];
      }));
    }
    render();
    return { dom, top: true, update(update) {
      if (update.selectionSet || update.docChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) render();
    } };
  }

  function foldRange(state, fence, { outer, inner }) {
    if (!inner) return;
    const { to: from } = state.doc.lineAt(fence.documentOffset(outer.from));
    const to = fence.documentOffset(inner.to, -1);
    if (to > from + 1) return { from, to };
  }

  function symbolFold(state, lineStart, lineEnd) {
    for (const fence of codeFences(state, lineStart, lineEnd)) {
      for (const symbol of symbols(fence)) {
        const start = fence.documentOffset(symbol.outer.from);
        if (start < lineStart || start > lineEnd) continue;
        const fold = foldRange(state, fence, symbol);
        if (fold) return fold;
      }
    }
  }

  function errorElement(message, content = '') {
    const marker = document.createElement('span');
    marker.className = content ? 'lode-code-error-range' : 'lode-code-error';
    marker.title = message;
    if (!content) {
      marker.setAttribute('role', 'img');
      marker.setAttribute('aria-label', message);
    }
    marker.textContent = content;
    return marker;
  }

  class SyntaxErrorMarker extends WidgetType {
    constructor(message) { super(); this.message = message; }
    eq(other) { return this.message === other.message; }
    toDOM() { return errorElement(this.message); }
  }

  function diagnostics(view) {
    const marks = [];
    for (const fence of codeFences(view.state, view.viewport.from, view.viewport.to)) {
      const analysis = navigation.inspect(fence.language, fence.source);
      if (!analysis) continue;
      for (const error of analysis.errors()) {
        const from = fence.documentOffset(error.from);
        const line = view.state.doc.lineAt(from);
        if (line.to < view.viewport.from || from > view.viewport.to) continue;
        const end = Math.min(line.to, fence.documentOffset(error.to, -1));
        if (end > from) {
          marks.push(Decoration.mark({ class: 'lode-code-error-range', attributes: { title: error.message } }).range(from, end));
        } else {
          marks.push(Decoration.widget({ widget: new SyntaxErrorMarker(error.message), side: -1 }).range(from));
        }
      }
    }
    return Decoration.set(marks, true);
  }

  function renderedDiagnostics(root) {
    const decorated = [];
    for (const code of root.querySelectorAll('pre > code[class]')) {
      const language = [...code.classList].find((name) => name.startsWith('language-'))?.slice(9).toLowerCase();
      const source = code.textContent;
      if (!language || code.childElementCount || source.length > 512 * 1024) continue;
      const errors = navigation.inspect(language, source)?.errors();
      if (!errors?.length) continue;
      const fragment = document.createDocumentFragment();
      let end = 0;
      for (const { from, to, message } of errors) {
        if (from < end) continue;
        fragment.append(source.slice(end, from));
        const marker = errorElement(message, source.slice(from, to));
        fragment.append(marker);
        decorated.push(marker);
        end = to;
      }
      fragment.append(source.slice(end));
      code.replaceChildren(fragment);
    }
    return () => {
      for (const marker of decorated) marker.replaceWith(...marker.childNodes);
    };
  }

  codeMirror.register([
    outlineOpen,
    showPanel.from(outlineOpen, (open) => open ? outlinePanel : null),
    EditorView.baseTheme({
      '.lode-code-breadcrumbs, .lode-code-outline': {
        backgroundColor: 'var(--panel)', color: 'var(--text)', borderBlockEnd: '1px solid var(--line)',
        padding: '0.25rem 0.6rem',
      },
      '.lode-code-breadcrumbs:not([hidden]), .lode-code-outline-header': { display: 'flex', alignItems: 'center', gap: '0.35rem' },
      '.lode-code-breadcrumbs:not([hidden])': { overflowX: 'auto' },
      '.lode-code-outline-header': { justifyContent: 'space-between' },
      '.lode-code-outline ul': { listStyle: 'none', margin: 0, padding: 0, maxHeight: '13rem', overflow: 'auto' },
      '.lode-code-outline li button': { width: '100%', display: 'flex', justifyContent: 'space-between', gap: '0.75rem' },
      '.lode-code-outline li button span': { color: 'var(--muted)', whiteSpace: 'nowrap' },
    }),
  ]);

  const diagnosticExtension = ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = diagnostics(view); }
    update(update) {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = diagnostics(update.view);
      }
    }
  }, { decorations: (plugin) => plugin.decorations });
  let stopDiagnostics;
  function updateDiagnostics(settings) {
    if (settings['syntax-errors'] !== true) {
      stopDiagnostics?.();
      stopDiagnostics = undefined;
    } else if (!stopDiagnostics) {
      const unregister = codeMirror.register(diagnosticExtension);
      const unrender = api.markdown.registerRenderHook('live-preview', renderedDiagnostics);
      const unstyle = api.addStyle(`
        .lode-code-error-range { text-decoration: underline wavy var(--danger, #c33); }
        .lode-code-error::before { content: '⚠'; color: var(--danger, #c33); }
      `);
      stopDiagnostics = () => { unregister(); unrender(); unstyle(); };
    }
  }
  let stopBreadcrumbs;
  let stopSymbolFolds;
  function updateSettings(settings) {
    updateDiagnostics(settings);
    if (settings.breadcrumbs === false) {
      stopBreadcrumbs?.();
      stopBreadcrumbs = undefined;
    } else {
      stopBreadcrumbs ??= codeMirror.register(showPanel.of(breadcrumbs));
    }
    if (settings['symbol-fold-gutter'] === false) {
      stopSymbolFolds?.();
      stopSymbolFolds = undefined;
    } else {
      stopSymbolFolds ??= codeMirror.register(foldService.of(symbolFold));
    }
  }
  updateSettings(api.settings);
  api.onSettingsChange?.(updateSettings);

  api.commands.register('code-outline', {
    title: t('Toggle Code Outline'),
    available: ({ path }) => !!activeEditor(path),
    run: ({ path }) => {
      const view = activeEditor(path);
      if (view) toggle(view);
    },
  });
  api.commands.register('jump-to-function', {
    title: t('Jump to Function'),
    keywords: t('code symbol method outline'),
    available: ({ path }) => !!activeEditor(path),
    async run({ path }) {
      const view = activeEditor(path);
      if (!view) return;
      const { doc } = view.state;
      const functions = noteSymbols(view.state).filter(({ kind }) => kind === 'function');
      const id = await api.dialogs.suggest({
        title: t('Jump to Function'),
        placeholder: functions.length ? t('Search functions') : t('No functions in supported code blocks'),
        items: functions.map(({ name, scope, line }, index) => ({
          id: String(index), label: name,
          detail: scope ? t('{scope} · Line {line}', { scope, line }) : t('Line {line}', { line }),
        })),
      });
      if (id !== null && !signal.aborted && activeEditor(path) === view && view.state.doc === doc) {
        const item = functions[Number(id)];
        if (item) jumpTo(view, item.position);
      }
    },
  });
  api.commands.register('expand-syntax-selection', {
    title: t('Expand Selection by Syntax'),
    available: ({ path }) => !!activeEditor(path),
    run({ path }) {
      const view = activeEditor(path);
      if (!view) return;
      const { state } = view;
      const ranges = state.selection.ranges.map((selection) => {
        const fence = codeFences(state, selection.from, selection.to, 30)[0];
        const from = fence?.sourceOffset(selection.from);
        const to = selection.empty ? from : fence?.sourceOffset(selection.to, -1);
        if (from === undefined || to === undefined) return selection;
        const expanded = navigation.inspect(fence.language, fence.source)?.expand(from, to);
        if (!expanded) return selection;
        const start = fence.documentOffset(expanded.from);
        const end = fence.documentOffset(expanded.to, -1);
        return selection.anchor <= selection.head ? EditorSelection.range(start, end) : EditorSelection.range(end, start);
      });
      view.dispatch({ selection: EditorSelection.create(ranges, state.selection.mainIndex), scrollIntoView: true });
    },
  });
  api.commands.register('fold-code-symbol', {
    title: t('Toggle Function or Class Fold'),
    available: ({ path }) => !!activeEditor(path),
    run({ path }) {
      const view = activeEditor(path);
      if (!view) return;
      const { state } = view;
      const head = state.selection.main.head;
      const fence = codeFences(state, head, head, 30)[0];
      const offset = fence?.sourceOffset(head);
      if (offset === undefined) return;
      const symbol = symbols(fence).filter(({ outer, inner }) => inner && outer.from <= offset && offset < outer.to).at(-1);
      if (!symbol) return;
      const fold = foldRange(state, fence, symbol);
      if (!fold) return;
      let isFolded = false;
      foldedRanges(state).between(fold.from, fold.to, (from, to) => { if (from === fold.from && to === fold.to) isFolded = true; });
      view.dispatch({ effects: (isFolded ? unfoldEffect : foldEffect).of(fold) });
    },
  });
}
