import { t } from './translate';
import {
  archiveCards, cardChecked, cardLabel, cardText, cardWithText, checkCard, column,
  moveCard, parseBoard, readBoardAt, writeBoard,
} from './inline-board.js';
import { inlineBoardStyle } from './inline-board-style.js';

const sourceAttribute = 'data-lode-tasks-board-source';
const selector = `[${sourceAttribute}]`;
const dragType = 'application/x-lode-kanban-card';
const escapeAttribute = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function element(document, tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(document, label, action) {
  const node = element(document, 'button', label);
  node.type = 'button';
  node.onclick = action;
  return node;
}

function actionMenu(document, label) {
  const menu = element(document, 'details', undefined, 'lode-kanban-actions');
  const summary = element(document, 'summary', t('Actions'));
  summary.setAttribute('aria-label', label);
  const actions = element(document, 'div');
  menu.append(summary, actions);
  return { menu, actions };
}

function cardMarkup(node, text, live) {
  const document = node.ownerDocument;
  let from = 0;
  for (const match of text.matchAll(/\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]+))?\]\]/gu)) {
    node.append(text.slice(from, match.index));
    const target = match[1].trim();
    const link = element(document, 'a', match[2]?.trim() || target);
    link.href = '#';
    link.dataset.kind = 'wiki';
    link.dataset.target = target;
    if (live) {
      link.onclick = (event) => {
        if (event.ctrlKey || event.metaKey) return;
        // Use the host's link navigation for a board click without entering Markdown source.
        event.preventDefault();
        event.stopPropagation();
        link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      };
    }
    node.append(link);
    from = match.index + match[0].length;
  }
  node.append(text.slice(from));
}

function editText(api, title, label, value, validate, multiline) {
  return api.dialogs.open({
    title,
    mount(container, { close }) {
      const document = container.ownerDocument;
      const form = element(document, 'form', undefined, 'lode-kanban-form');
      const field = element(document, multiline ? 'textarea' : 'input');
      field.setAttribute('aria-label', label);
      field.autofocus = true;
      field.required = true;
      field.maxLength = Math.max(value.length, multiline ? 12000 : 120);
      field.value = value;
      field.oninput = () => field.setCustomValidity('');
      if (multiline) {
        field.rows = 5;
        const help = element(document, 'p', t('Use the first line for the title. Add details on the following lines.'));
        form.append(help);
      }
      const save = element(document, 'button', t('Save'));
      save.type = 'submit';
      form.append(field, save, button(document, t('Cancel'), () => close()));
      form.onsubmit = (event) => {
        event.preventDefault();
        try { validate(field.value); }
        catch (error) {
          field.setCustomValidity(error.message);
          field.reportValidity();
          return;
        }
        close(field.value);
      };
      container.append(form);
      return () => form.remove();
    },
  });
}

function mountBoard(api, container, root, context, editor, locations) {
  const document = container.ownerDocument;
  const expected = container.getAttribute(sourceAttribute);
  const fallback = [...container.childNodes];
  const board = element(document, 'section', undefined, 'lode-kanban');
  board.setAttribute('aria-label', t('Kanban board'));
  const status = element(document, 'div', undefined, 'lode-kanban-status');
  status.setAttribute('role', 'status');
  const locate = () => editor && root.isConnected && editor.contentDOM.contains(root)
    ? readBoardAt(editor.state.doc, editor.posAtDOM(root), expected) : undefined;
  const location = locate();

  let lanes;
  try { lanes = parseBoard(expected); }
  catch (error) {
    status.textContent = t('{reason} Edit the board in Markdown to fix it.', { reason: error.message });
    container.prepend(status);
    return () => status.remove();
  }

  const canEdit = location && !editor.state.readOnly;
  const previous = locations?.get(location?.position);
  const ui = previous ?? { query: '', showingArchive: false };
  const resumeFocus = ui.focus && document.activeElement === document.body;
  ui.focus = false;
  let dragging;
  let highlighted;
  let dialogOpen = false;
  let scrollFrame;
  let scrollStep = 0;

  function commit(change) {
    if (!canEdit || context.signal.aborted || !container.isConnected) return;
    try {
      const range = locate();
      if (!range || editor.state.readOnly || editor.compositionStarted) {
        throw new Error(t('The board changed. Open it again before making another edit.'));
      }
      const updated = parseBoard(expected);
      change(updated);
      const body = writeBoard(updated);
      if (body === writeBoard(lanes)) return;
      ui.focus = board.contains(document.activeElement);
      locations.set(range.position, ui);
      const { Transaction } = api.codeMirror.state;
      editor.dispatch({
        changes: { from: range.from, to: range.to, insert: body ? body + '\n' : '' },
        annotations: Transaction.userEvent.of('input.kanban'),
      });
    } catch (error) {
      status.textContent = error.message;
    }
  }

  async function prompt(title, label, value, validate, change, multiline = false) {
    if (dialogOpen) return;
    dialogOpen = true;
    try {
      const result = await editText(api, title, label, value, validate, multiline);
      if (typeof result === 'string') commit((updated) => change(updated, result));
    } catch (error) {
      if (!context.signal.aborted) status.textContent = error.message;
    } finally {
      dialogOpen = false;
    }
  }

  function endDrag() {
    highlighted?.classList.remove('is-drop-target');
    highlighted = undefined;
    dragging = undefined;
    stopScrolling();
  }

  function stopScrolling() {
    scrollStep = 0;
    if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
    scrollFrame = undefined;
  }

  function scrollWhileDragging() {
    scrollFrame = undefined;
    if (!dragging || !scrollStep) return;
    const before = columns.scrollLeft;
    columns.scrollLeft += scrollStep;
    if (columns.scrollLeft !== before) scrollFrame = requestAnimationFrame(scrollWhileDragging);
  }

  function dropZone(node, lane, before) {
    node.addEventListener('dragover', (event) => {
      if (!dragging || !event.dataTransfer?.types.includes(dragType)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      if (highlighted !== node) {
        highlighted?.classList.remove('is-drop-target');
        node.classList.add('is-drop-target');
        highlighted = node;
      }
    });
    node.addEventListener('dragleave', (event) => {
      if (highlighted === node && !node.contains(event.relatedTarget)) {
        node.classList.remove('is-drop-target');
        highlighted = undefined;
      }
    });
    node.addEventListener('drop', (event) => {
      if (!dragging || event.dataTransfer?.getData(dragType) !== 'card') return;
      event.preventDefault();
      event.stopPropagation();
      const { source, index } = dragging;
      endDrag();
      commit((updated) => moveCard(updated, source, index, lane, before));
    });
  }

  function renderCard(card, lane, laneIndex, index) {
    const { label, due, tags } = cardLabel(card);
    const cardName = label.replace(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/gu, (_, target, alias) => alias || target);
    const article = element(document, 'li', undefined, 'lode-kanban-card');
    const header = element(document, 'div', undefined, 'lode-kanban-card-title');
    const checkbox = element(document, 'input');
    checkbox.type = 'checkbox';
    checkbox.checked = cardChecked(card);
    checkbox.disabled = !canEdit;
    checkbox.setAttribute('aria-label', t('Complete {card}', { card: cardName }));
    checkbox.onchange = () => {
      const checked = checkbox.checked;
      checkbox.checked = cardChecked(card);
      commit((updated) => checkCard(updated[laneIndex].cards[index], checked));
    };
    const title = element(document, 'span');
    cardMarkup(title, label, Boolean(editor));
    header.append(checkbox, title);
    article.append(header);
    const detail = cardText(card).split('\n').slice(1).join('\n');
    if (detail) {
      const description = element(document, 'div', undefined, 'lode-kanban-detail');
      cardMarkup(description, detail, Boolean(editor));
      article.append(description);
    }
    if (tags.length || due.length) {
      const badges = element(document, 'div', undefined, 'lode-kanban-badges');
      for (const date of due) {
        const badge = element(document, 'time', date);
        badge.dateTime = date;
        badge.title = t('Due {date}', { date });
        badges.append(badge);
      }
      for (const tag of tags) badges.append(element(document, 'span', tag));
      article.append(badges);
    }
    if (!canEdit) return article;

    const { menu, actions } = actionMenu(document, t('Actions for {card}', { card: cardName }));
    actions.append(button(document, t('Edit card'), () => prompt(t('Edit card'), t('Card Markdown'), cardText(card),
      (text) => cardWithText(text, card), (updated, text) => {
        updated[laneIndex].cards[index] = cardWithText(text, card);
      }, true)));
    const move = element(document, 'select');
    move.setAttribute('aria-label', t('Move {card} to column', { card: cardName }));
    move.append(element(document, 'option', t('Move to…')));
    move.options[0].value = '';
    lanes.forEach((target, targetIndex) => {
      if (targetIndex === laneIndex || target.archive) return;
      const option = element(document, 'option', target.title);
      option.value = String(targetIndex);
      move.append(option);
    });
    move.onchange = () => {
      const target = move.value;
      move.value = '';
      if (target !== '') commit((updated) => moveCard(updated, laneIndex, index, Number(target)));
    };
    if (move.options.length > 1) actions.append(move);
    if (index > 0) actions.append(button(document, t('Move up'), () =>
      commit((updated) => moveCard(updated, laneIndex, index, laneIndex, index - 1))));
    if (index + 1 < lane.cards.length) actions.append(button(document, t('Move down'), () =>
      commit((updated) => moveCard(updated, laneIndex, index, laneIndex, index + 2))));
    if (!lane.archive) actions.append(button(document, t('Archive card'), () =>
      commit((updated) => archiveCards(updated, laneIndex, (_, position) => position === index))));
    header.append(menu);

    article.draggable = true;
    article.addEventListener('dragstart', (event) => {
      if (event.target.closest('a, button, input, select, summary') || !event.dataTransfer) {
        event.preventDefault();
        return;
      }
      dragging = { source: laneIndex, index };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(dragType, 'card');
    });
    article.addEventListener('dragend', endDrag);
    dropZone(article, laneIndex, index);
    return article;
  }

  function renderLane(lane, index) {
    const section = element(document, 'section', undefined, 'lode-kanban-lane');
    section.setAttribute('aria-label', lane.title);
    const header = element(document, 'div', undefined, 'lode-kanban-lane-title');
    const title = element(document, 'h3', lane.title);
    const count = element(document, 'span', String(lane.cards.length), 'lode-kanban-count');
    title.append(' ', count);
    header.append(title);
    if (canEdit && !lane.archive) {
      const { menu, actions } = actionMenu(document, t('{column} column actions', { column: lane.title }));
      actions.append(button(document, t('Rename column'), () => prompt(t('Rename column'), t('Column name'), lane.title,
        (text) => column(lanes, text, lane),
        (updated, text) => { updated[index] = column(updated, text, updated[index]); })));
      const active = lanes.map((entry, number) => entry.archive ? -1 : number).filter((number) => number >= 0);
      const position = active.indexOf(index);
      for (const [offset, label] of [[-1, t('Move column left')], [1, t('Move column right')]]) {
        const target = active[position + offset];
        if (target !== undefined) actions.append(button(document, label, () => commit((updated) => {
          [updated[index], updated[target]] = [updated[target], updated[index]];
        })));
      }
      if (lane.cards.some(cardChecked)) actions.append(button(document, t('Archive completed cards'), () =>
        commit((updated) => archiveCards(updated, index, cardChecked))));
      if (!lane.cards.length) actions.append(button(document, t('Remove empty column'), () =>
        commit((updated) => { updated.splice(index, 1); })));
      header.append(menu);
    }

    const list = element(document, 'ul');
    list.setAttribute('aria-label', t('{column} cards', { column: lane.title }));
    let visible = 0;
    const query = ui.query.trim().toLowerCase();
    lane.cards.forEach((card, cardIndex) => {
      if (query && !cardText(card).toLowerCase().includes(query)) return;
      list.append(renderCard(card, lane, index, cardIndex));
      visible++;
    });
    count.textContent = query ? visible + '/' + lane.cards.length : String(lane.cards.length);
    section.append(header, list);
    if (!visible) section.append(element(document, 'p', query ? t('No matching cards') : t('No cards')));
    if (canEdit) {
      dropZone(section, index, lane.cards.length);
      if (!lane.archive) {
        const add = button(document, t('Add card'), () => prompt(t('Add card'), t('Card Markdown'), '',
          cardWithText, (updated, text) => { updated[index].cards.push(cardWithText(text)); }, true));
        add.setAttribute('aria-label', t('Add card to {column}', { column: lane.title }));
        section.append(add);
      }
    }
    return section;
  }

  const toolbar = element(document, 'div', undefined, 'lode-kanban-toolbar');
  const filter = element(document, 'input');
  filter.type = 'search';
  filter.placeholder = t('Filter cards');
  filter.setAttribute('aria-label', t('Filter cards'));
  filter.value = ui.query;
  filter.oninput = () => { ui.query = filter.value; renderColumns(); };
  toolbar.append(filter);
  if (canEdit) {
    toolbar.append(button(document, t('Add column'), () => prompt(t('Add column'), t('Column name'), '',
      (text) => column(lanes, text), (updated, text) => { updated.push(column(updated, text)); })));
    toolbar.append(button(document, t('Edit Markdown'), () => {
      const range = locate();
      if (!range) return;
      editor.dispatch({ selection: { anchor: range.position } });
      editor.focus();
    }));
  }
  const archived = lanes.find((lane) => lane.archive)?.cards.length ?? 0;
  const archiveToggle = button(document, t('Archive ({count})', { count: archived }), () => {
    ui.showingArchive = !ui.showingArchive;
    renderColumns();
  });
  if (archived || ui.showingArchive) toolbar.append(archiveToggle);

  const columns = element(document, 'div', undefined, 'lode-kanban-columns');
  columns.addEventListener('dragover', (event) => {
    if (!dragging) return;
    const { left, right } = columns.getBoundingClientRect();
    scrollStep = event.clientX < left + 30 ? -10 : event.clientX > right - 30 ? 10 : 0;
    if (scrollStep && scrollFrame === undefined) scrollFrame = requestAnimationFrame(scrollWhileDragging);
  }, true);
  columns.addEventListener('dragleave', (event) => {
    if (!columns.contains(event.relatedTarget)) stopScrolling();
  });
  function renderColumns() {
    endDrag();
    archiveToggle.setAttribute('aria-pressed', String(ui.showingArchive));
    const visible = lanes.flatMap((lane, index) => lane.archive === ui.showingArchive ? [renderLane(lane, index)] : []);
    if (!visible.length) visible.push(element(document, 'p', ui.showingArchive ? t('No archived cards') : t('No columns')));
    columns.replaceChildren(...visible);
    editor?.requestMeasure();
  }

  if (editor) {
    board.addEventListener('click', (event) => {
      if (event.target.closest('a') && (event.ctrlKey || event.metaKey)) return;
      event.stopPropagation();
      if (event.target.closest('a')) event.preventDefault();
    });
  }
  board.append(toolbar, status, columns);
  renderColumns();
  container.replaceChildren(board);
  if (resumeFocus) filter.focus({ preventScroll: true });
  return () => {
    endDrag();
    if (board.parentNode === container) container.replaceChildren(...fallback);
  };
}

export function registerInlineBoards(api) {
  api.addStyle(inlineBoardStyle);
  api.markdown.registerSerializer('board', ({ body, argument, closed, html }) => closed && !argument
    ? '<div ' + sourceAttribute + '="' + escapeAttribute(body) + '">' + html + '</div>'
    : null);
  const draftUi = new WeakMap();
  for (const surface of ['live-preview', 'reading']) {
    api.markdown.registerRenderHook(surface, (root, context) => {
      const editorRoot = context.scope === 'widget' && root.closest('.cm-editor');
      const editor = editorRoot ? api.codeMirror.view.EditorView.findFromDOM(editorRoot) : undefined;
      if (editor && !draftUi.has(editor)) draftUi.set(editor, new Map());
      const scope = root.closest('[data-embed-path]');
      const cleanup = [...root.querySelectorAll(selector)]
        .filter((container) => container.closest('[data-embed-path]') === scope)
        .map((container) => mountBoard(api, container, root, context, editor, draftUi.get(editor)));
      return () => cleanup.forEach((release) => release());
    });
  }
}
