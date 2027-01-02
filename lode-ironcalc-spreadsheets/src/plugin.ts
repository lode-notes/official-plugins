import { t } from '../../shared/translate.js';
import { openWorkbook, type Workbook } from './workbook.ts';
import { address, excelColumns, excelRows, parseAddress, type Cell } from './xlsx.ts';

declare const LODE_SPREADSHEET_CSS: string;
type ProjectFile = { path: string; size: number; stamp: string };
type ProjectFiles = {
  stat(path: string): Promise<ProjectFile>;
  read(file: ProjectFile, maxBytes: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>>;
  importFile(folder: string, file: File): Promise<string>;
  replace?(file: ProjectFile, bytes: Blob, signal: AbortSignal): Promise<ProjectFile>;
};
type Mount = (element: HTMLElement, context: { path: string; signal: AbortSignal }) => () => void;
type Host = {
  platform: 'desktop' | 'mobile';
  signal: AbortSignal;
  readonly settings?: Readonly<Partial<Record<string, string | boolean>>>;
  addStyle(css: string): () => void;
  projectFiles?: ProjectFiles;
  workspace: { registerFileViewer(extension: string, mount: Mount): () => void };
};
type Session = {
  path: string;
  file?: ProjectFile;
  book?: Workbook;
  dirty: boolean;
  loading: boolean;
  saving: boolean;
  status: string;
  error: string;
  listeners: Set<() => void>;
};

const extensions = ['xlsx', 'csv', 'tsv'];
const maxBytes = 16 * 1024 * 1024;
const describe = (error: unknown) => error instanceof Error ? error.message : String(error);
const notify = (session: Session) => { for (const listener of session.listeners) listener(); };

function markdownTableCell(text: string) {
  return text.replace(/[&<>\\]/g, (character) => `&#${character.charCodeAt(0)};`)
    .replace(/[|`*_~[\]$]|=(?==)|%(?=%)/g, '\\$&').replace(/\r\n?|\n/g, '<br>');
}

export function activate(api: Host) {
  if (api.platform !== 'desktop') return;
  const files = api.projectFiles;
  const sessions = new Map<string, Session>();
  const style = api.addStyle(LODE_SPREADSHEET_CSS);

  const load = async (session: Session) => {
    session.loading = true;
    session.error = '';
    notify(session);
    try {
      if (!files) throw new Error(t('This Lode build does not provide access to project attachments.'));
      const file = await files.stat(session.path);
      const bytes = await files.read(file, maxBytes, api.signal);
      api.signal.throwIfAborted();
      const book = await openWorkbook(session.path, bytes);
      if (api.signal.aborted || sessions.get(session.path) !== session) { book.dispose(); return; }
      session.book?.dispose();
      session.file = file;
      session.book = book;
      session.dirty = false;
      session.status = '';
    } catch (error) { if (!api.signal.aborted) session.error = describe(error); }
    finally { session.loading = false; notify(session); }
  };

  const save = async (session: Session, copy: boolean) => {
    const { book, file } = session;
    if (!files || !book || !file || !session.dirty || session.saving) return;
    session.saving = true;
    session.error = '';
    session.status = '';
    notify(session);
    try {
      const bytes = new Uint8Array(book.serialize());
      if (bytes.length > maxBytes) throw new Error(t('The edited spreadsheet exceeds the 16 MiB editing limit.'));
      if (copy) {
        const split = session.path.lastIndexOf('/');
        const folder = split < 0 ? '' : session.path.slice(0, split);
        const name = session.path.slice(split + 1).replace(/\.(xlsx|csv|tsv)$/i, ' edited.$1');
        const destination = await files.importFile(folder, new File([bytes], name));
        session.status = `Saved a copy to ${destination}.`;
      } else if (files.replace) {
        const latest = await files.replace(file, new Blob([bytes]), api.signal);
        if (api.signal.aborted) return;
        book.accepted(bytes);
        session.file = latest;
        session.dirty = false;
        session.status = t('Saved.');
      }
    } catch (error) { if (!api.signal.aborted) session.error = describe(error); }
    finally {
      session.saving = false;
      notify(session);
      release(session);
    }
  };

  function release(session: Session) {
    if (sessions.get(session.path) === session && !session.listeners.size && !session.dirty && !session.saving) {
      session.book?.dispose();
      session.book = undefined;
      sessions.delete(session.path);
    }
  }

  const mount: Mount = (element, { path, signal }) => {
    let session = sessions.get(path);
    if (!session) {
      session = { path, dirty: false, loading: false, saving: false, status: '', error: '', listeners: new Set() };
      sessions.set(path, session);
    }
    const current = session;
    const cleanup = mountEditor(element, current, {
      replace: !!files?.replace, load: () => void load(current), save: (copy) => void save(current, copy),
    }, api.settings);
    if (!current.book && !current.loading && !signal.aborted) void load(current);
    return () => { cleanup(); release(current); };
  };
  const unregister = extensions.map((extension) => api.workspace.registerFileViewer(extension, mount));
  return () => {
    for (const stop of unregister) stop();
    style();
    for (const session of sessions.values()) {
      session.listeners.clear();
      session.book?.dispose();
      session.book = undefined;
    }
    sessions.clear();
  };
}

function mountEditor(root: HTMLElement, state: Session,
  actions: { replace: boolean; load(): void; save(copy: boolean): void }, settings: Host['settings']) {
  const pageSize = settings?.['grid-page-size'];
  const [displayRows, displayColumns] = pageSize === '14 rows × 6 columns' ? [14, 6]
    : pageSize === '42 rows × 16 columns' ? [42, 16] : [28, 12];
  const enterMovement = settings?.['enter-movement'];
  const document = root.ownerDocument;
  const add = <K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className = '', label = '') => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (label) element.textContent = label;
    parent.append(element);
    return element;
  };
  const view = add(root, 'section', 'lode-ironcalc');
  view.setAttribute('aria-label', `Spreadsheet ${state.path}`);
  const toolbar = add(view, 'div', 'ironcalc-toolbar');
  const sheetPicker = add(toolbar, 'select');
  sheetPicker.setAttribute('aria-label', t('Worksheet'));
  const saveButton = actions.replace ? add(toolbar, 'button', 'ironcalc-primary', 'Save') : undefined;
  const copyButton = add(toolbar, 'button', '', 'Save a copy');
  const copyRowButton = add(toolbar, 'button', '', 'Copy row as Markdown');
  const reload = add(toolbar, 'button', '', 'Reload');
  const feedback = add(view, 'div', 'ironcalc-feedback');
  const status = add(feedback, 'div');
  status.setAttribute('role', 'status');
  const error = add(feedback, 'div', 'ironcalc-error');
  error.setAttribute('role', 'alert');
  const discardPrompt = add(view, 'div', 'ironcalc-toolbar');
  add(discardPrompt, 'span', '', 'Reloading discards unsaved edits.');
  const discard = add(discardPrompt, 'button', '', 'Discard and reload');
  const keep = add(discardPrompt, 'button', '', 'Keep editing');
  discardPrompt.hidden = true;
  const editor = add(view, 'div', 'ironcalc-editor');
  const location = add(editor, 'form', 'ironcalc-location');
  const addressInput = add(location, 'input');
  addressInput.maxLength = 10;
  addressInput.setAttribute('aria-label', t('Go to cell'));
  const editForm = add(editor, 'form', 'ironcalc-value');
  const input = add(editForm, 'textarea');
  input.rows = 1;
  input.spellcheck = false;
  const apply = add(editForm, 'button', '', 'Apply');
  const viewport = add(view, 'div', 'ironcalc-viewport');
  const table = add(viewport, 'table');
  const head = add(table, 'thead');
  const body = add(table, 'tbody');
  const navigation = add(view, 'div', 'ironcalc-navigation');
  let sheet = 0;
  let cell: Cell = { row: 1, column: 1 };
  let book: Workbook | undefined;
  let oldBook: Workbook | undefined;
  let visibleCell: HTMLButtonElement | undefined;
  let currentValue = '';

  function select(next: Cell, focus: boolean) {
    if (!commit()) return;
    cell = next;
    render();
    if (focus) visibleCell?.focus();
  }

  const directions = [
    ['←', 'Previous columns', 0, -displayColumns], ['→', 'Next columns', 0, displayColumns],
    ['↑', 'Previous rows', -displayRows, 0], ['↓', 'Next rows', displayRows, 0],
  ] as const;
  for (const [symbol, title, rows, columns] of directions) {
    const button = add(navigation, 'button', '', symbol);
    button.setAttribute('aria-label', title);
    button.addEventListener('click', () => move(rows, columns, false));
  }

  function move(rows: number, columns: number, focus: boolean) {
    select({ row: Math.min(excelRows, Math.max(1, cell.row + rows)),
      column: Math.min(excelColumns, Math.max(1, cell.column + columns)) }, focus);
  }

  function commit() {
    if (!book || book !== state.book || state.saving || state.loading || input.value === currentValue || !book.editable(sheet, cell)) return true;
    try {
      book.edit(sheet, cell, input.value);
      state.error = '';
      state.status = '';
      state.dirty = true;
      notify(state);
      return true;
    } catch (failure) {
      state.error = describe(failure);
      error.textContent = state.error;
      return false;
    }
  }

  function renderFeedback() {
    status.textContent = state.loading ? t('Opening spreadsheet…') : state.saving ? 'Saving…' : state.status
      || (!actions.replace && book ? 'Save a copy to keep edits on this Lode version.' : state.dirty ? 'Unsaved changes' : '');
    error.textContent = state.error;
  }

  function render() {
    book = state.book;
    view.setAttribute('aria-busy', String(state.loading || state.saving));
    renderFeedback();
    const disabled = state.loading || state.saving;
    if (saveButton) saveButton.disabled = disabled || (!state.dirty && input.value === currentValue);
    copyButton.disabled = disabled || (!state.dirty && input.value === currentValue);
    copyRowButton.disabled = disabled || !book;
    reload.disabled = disabled;
    if (disabled) discardPrompt.hidden = true;
    sheetPicker.hidden = !book || book.sheets.length < 2;
    sheetPicker.disabled = disabled;
    editor.hidden = viewport.hidden = navigation.hidden = !book;
    if (!book) return;
    if (book !== oldBook) {
      oldBook = book;
      sheet = book.sheets[0].index;
      sheetPicker.replaceChildren();
      for (const item of book.sheets) add(sheetPicker, 'option', '', item.name).value = String(item.index);
    }
    const label = address(cell.row, cell.column);
    addressInput.value = label;
    input.setAttribute('aria-label', `Edit ${label}`);
    input.readOnly = disabled || !book.editable(sheet, cell);
    apply.disabled = input.readOnly;
    currentValue = book.value(sheet, cell);
    input.value = currentValue;
    const startRow = Math.floor((cell.row - 1) / displayRows) * displayRows + 1;
    const startColumn = Math.floor((cell.column - 1) / displayColumns) * displayColumns + 1;
    const lastRow = Math.min(excelRows, startRow + displayRows - 1);
    const lastColumn = Math.min(excelColumns, startColumn + displayColumns - 1);
    head.replaceChildren();
    body.replaceChildren();
    const header = add(head, 'tr');
    add(header, 'th', 'ironcalc-row-number');
    for (let column = startColumn; column <= lastColumn; column++) {
      add(header, 'th', column === cell.column ? 'ironcalc-axis-active' : '', address(0, column)).scope = 'col';
    }
    for (let row = startRow; row <= lastRow; row++) {
      const line = add(body, 'tr');
      add(line, 'th', row === cell.row ? 'ironcalc-row-number ironcalc-axis-active' : 'ironcalc-row-number', String(row)).scope = 'row';
      for (let column = startColumn; column <= lastColumn; column++) {
        const coordinates = { row, column };
        const text = book.value(sheet, coordinates, true);
        const position = address(row, column);
        const selected = row === cell.row && column === cell.column;
        const button = add(add(line, 'td'), 'button', '', text);
        button.dataset.cell = position;
        button.title = text;
        button.tabIndex = selected ? 0 : -1;
        button.setAttribute('aria-label', text ? `${position}, ${text}` : position);
        button.setAttribute('aria-pressed', String(selected));
        if (selected) visibleCell = button;
        const appearance = book.appearance?.(sheet, coordinates);
        if (appearance) {
          if (appearance.color) button.style.color = appearance.color;
          if (appearance.fill) button.style.backgroundColor = appearance.fill;
          if (appearance.bold) button.style.fontWeight = 'bold';
          if (appearance.italic) button.style.fontStyle = 'italic';
        }
      }
    }
  }

  saveButton?.addEventListener('click', () => { if (commit()) actions.save(false); });
  copyButton.addEventListener('click', () => { if (commit()) actions.save(true); });
  copyRowButton.addEventListener('click', async () => {
    if (!book || state.loading || state.saving) return;
    const { row } = cell;
    renderFeedback();
    try {
      const clipboard = document.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error(t('Clipboard access is unavailable.'));
      const width = Math.min(excelColumns, Math.max(1, book.rowWidth(sheet, row)));
      const values: string[] = [];
      for (let column = 1; column <= width; column++) {
        values.push(markdownTableCell(book.value(sheet, { row, column }, true)));
      }
      await clipboard.writeText(`| ${values.join(' | ')} |`);
      status.textContent = `Copied row ${row} as Markdown.`;
    } catch (failure) {
      error.textContent = `Could not copy row ${row}. ${describe(failure)}`;
    }
  });
  reload.addEventListener('click', () => {
    if (state.dirty || input.value !== currentValue) {
      discardPrompt.hidden = false;
      keep.focus();
    } else actions.load();
  });
  discard.addEventListener('click', actions.load);
  keep.addEventListener('click', () => { discardPrompt.hidden = true; reload.focus(); });
  sheetPicker.addEventListener('change', () => {
    if (!commit()) { sheetPicker.value = String(sheet); return; }
    sheet = Number(sheetPicker.value);
    cell = { row: 1, column: 1 };
    render();
  });
  location.addEventListener('submit', (event) => {
    event.preventDefault();
    const next = parseAddress(addressInput.value);
    if (next) select(next, true);
    else { addressInput.setCustomValidity('Enter a cell address from A1 to XFD1048576.'); addressInput.reportValidity(); }
  });
  addressInput.addEventListener('input', () => addressInput.setCustomValidity(''));
  editForm.addEventListener('submit', (event) => { event.preventDefault(); if (commit()) visibleCell?.focus(); });
  input.addEventListener('input', () => {
    if (saveButton) saveButton.disabled = false;
    copyButton.disabled = false;
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); input.value = currentValue; visibleCell?.focus(); }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!input.readOnly && enterMovement === 'Move down') move(1, 0, true);
      else if (!input.readOnly && enterMovement === 'Move right') move(0, 1, true);
      else editForm.requestSubmit();
    }
  });
  table.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-cell]');
    const next = parseAddress(button?.dataset.cell ?? '');
    if (next && address(next.row, next.column) !== address(cell.row, cell.column)) select(next, true);
  });
  table.addEventListener('dblclick', () => { if (!input.readOnly) input.select(); });
  table.addEventListener('keydown', (event) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const offset = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
    if (offset) { event.preventDefault(); move(offset[0], offset[1], true); }
    else if ((event.key === 'F2' || event.key === 'Enter') && !input.readOnly) { event.preventDefault(); input.select(); }
    else if ((event.key === 'Delete' || event.key === 'Backspace') && !input.readOnly) {
      event.preventDefault();
      input.value = '';
      if (commit()) visibleCell?.focus();
    }
    else if (event.key.length === 1 && !input.readOnly) {
      event.preventDefault();
      input.focus();
      input.value = event.key;
      input.dispatchEvent(new Event('input'));
    }
  });
  view.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && actions.replace) {
      event.preventDefault();
      event.stopPropagation();
      if (commit()) actions.save(false);
    }
  });
  state.listeners.add(render);
  render();
  return () => { state.listeners.delete(render); commit(); view.remove(); };
}
