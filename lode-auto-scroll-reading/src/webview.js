import controlsCss from './controls.css';
import ar from './locales/ar.json';
import bn from './locales/bn.json';
import de from './locales/de.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import hi from './locales/hi.json';
import id from './locales/id.json';
import it from './locales/it.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import nl from './locales/nl.json';
import pl from './locales/pl.json';
import pt from './locales/pt.json';
import ru from './locales/ru.json';
import th from './locales/th.json';
import uk from './locales/uk.json';
import vi from './locales/vi.json';
import zhCN from './locales/zh-CN.json';
import zhTW from './locales/zh-TW.json';
import { defaultSpeed, maxSpeed, minSpeed, pixelsPerSecond, readingEffort, readingSpeed, speedStep } from './pace.js';

const catalogs = { ar, bn, de, es, fr, hi, id, it, ja, ko, nl, pl, pt, ru, th, uk, vi, 'zh-CN': zhCN, 'zh-TW': zhTW };
const viewportSelector = '[data-lode-part="reading-pane"]';
const readingView = (view) => view === 'read' || view === 'split';

function loadPreferences(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    return { speed: readingSpeed(saved?.speed), mirror: saved?.mirror === true };
  } catch {
    return { speed: defaultSpeed, mirror: false };
  }
}

function readingTarget(document, path) {
  const note = document.querySelector('[data-lode-part="note-pane"][data-active] [data-lode-part="note"]:not([hidden])');
  if (note?.dataset.notePath !== path || !readingView(note.dataset.noteView)) return;
  const viewport = note.querySelector(viewportSelector);
  const article = viewport?.querySelector('[data-lode-part="markdown"]');
  if (article && viewport.clientHeight > 0) return { viewport, article };
}

function measureBlocks(viewport, article) {
  const origin = viewport.getBoundingClientRect().top + viewport.clientTop - viewport.scrollTop;
  const blocks = [];
  for (const element of article.children) {
    const { bottom, height } = element.getBoundingClientRect();
    if (height <= 0) continue;
    const code = element.matches('pre') ? element : element.querySelector('pre');
    const table = element.matches('table') ? element : element.querySelector('table');
    const codeLines = code ? (code.querySelector('code') ?? code).textContent.trimEnd().split('\n').length : 0;
    const tableCells = table?.querySelectorAll('th, td').length;
    blocks.push({ end: bottom - origin, height, effort: readingEffort(element.innerText ?? '', { codeLines, tableCells }) });
  }
  return blocks.sort((a, b) => a.end - b.end);
}

function startReading({ viewport, article }, preferences, settings, savePreferences, close, t) {
  const document = viewport.ownerDocument;
  const window = document.defaultView;
  const listeners = new AbortController();
  const { signal } = listeners;

  const dock = document.createElement('div');
  dock.className = 'lode-auto-scroll-dock';
  const toolbar = document.createElement('div');
  toolbar.className = 'lode-auto-scroll-controls';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', t('Auto-scroll controls'));
  const button = (text) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    return element;
  };
  const play = button(t('Pause'));
  const mirror = button(t('Mirror'));
  mirror.title = t('Mirror the reading text for a teleprompter');
  const stop = button(t('Stop'));
  const pace = document.createElement('input');
  pace.type = 'number';
  pace.min = String(minSpeed);
  pace.max = String(maxSpeed);
  pace.value = String(preferences.speed);
  pace.title = t('Reading pace in words per minute');
  const label = document.createElement('label');
  label.append(t('Words/min'), pace);
  const status = document.createElement('span');
  status.className = 'lode-auto-scroll-status';
  status.setAttribute('role', 'status');
  toolbar.append(play, label, mirror, stop, status);
  dock.append(toolbar);
  viewport.prepend(dock);
  viewport.setAttribute('data-lode-auto-scroll-reading', '');

  let running = false;
  let frame;
  let lastTime;
  let position;
  let actualPosition;
  let velocity = 0;
  let blocks;
  const limit = () => viewport.scrollHeight - viewport.clientHeight;

  function pause(message = '', ended = false) {
    running = false;
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
    play.textContent = ended ? t('Restart') : t('Resume');
    status.textContent = message;
  }

  function tick(now) {
    if (!running) return;
    if (!viewport.isConnected || !viewport.clientHeight) { close(); return; }
    const end = limit();
    if (end <= 1) { updateLayout(); return; }
    blocks ??= measureBlocks(viewport, article);
    const elapsed = Math.min(0.1, (now - (lastTime ?? now)) / 1000);
    lastTime = now;
    if (viewport.scrollTop !== actualPosition) position = viewport.scrollTop;
    const targetSpeed = pixelsPerSecond(blocks, position + viewport.clientHeight * 0.35, preferences.speed);
    velocity += (targetSpeed - velocity) * Math.min(1, elapsed * 8);
    position = Math.min(end, position + velocity * elapsed);
    viewport.scrollTop = position;
    actualPosition = viewport.scrollTop;
    if (position >= end || actualPosition >= end) { pause(t('End of note'), true); return; }
    frame = window.requestAnimationFrame(tick);
  }

  function resume() {
    if (running || play.disabled) return;
    if (viewport.scrollTop >= limit() - 1) viewport.scrollTop = 0;
    position = actualPosition = viewport.scrollTop;
    lastTime = undefined;
    velocity = 0;
    status.textContent = '';
    play.textContent = t('Pause');
    running = true;
    frame = window.requestAnimationFrame(tick);
  }

  function updateLayout() {
    if (!viewport.isConnected || !viewport.clientHeight) { close(); return; }
    blocks = undefined;
    const fits = limit() <= 1;
    if (fits) pause(t('This note fits in the reading pane.'));
    else if (play.disabled) status.textContent = '';
    play.disabled = fits;
  }

  function setSpeed(value) {
    preferences.speed = readingSpeed(value);
    pace.value = String(preferences.speed);
    savePreferences();
  }

  function setMirror() {
    mirror.setAttribute('aria-pressed', String(preferences.mirror));
    article.classList.toggle('lode-auto-scroll-mirrored', preferences.mirror);
  }

  play.addEventListener('click', () => running ? pause() : resume(), { signal });
  pace.addEventListener('change', () => setSpeed(Number.isFinite(pace.valueAsNumber) ? pace.valueAsNumber : preferences.speed), { signal });
  mirror.addEventListener('click', () => {
    preferences.mirror = !preferences.mirror;
    setMirror();
    savePreferences();
  }, { signal });
  stop.addEventListener('click', close, { signal });
  viewport.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target instanceof window.Element ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === ' ' && target?.closest('button, a, summary')) return;
    if (![' ', '+', '=', '-', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') close();
    else if (event.key === ' ') {
      if (event.repeat) return;
      if (running) pause();
      else resume();
    }
    else setSpeed(preferences.speed + (event.key === '-' ? -speedStep : speedStep));
  }, { signal });
  for (const type of ['wheel', 'touchmove']) {
    viewport.addEventListener(type, () => {
      if (running && settings['pause-on-manual-scroll'] !== false) pause();
    }, { passive: true, signal });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && running) pause(); }, { signal });

  const size = new window.ResizeObserver(updateLayout);
  size.observe(viewport);
  size.observe(article);
  const content = new window.MutationObserver(() => { blocks = undefined; });
  content.observe(article, { subtree: true, childList: true, characterData: true, attributes: true });
  setMirror();
  updateLayout();
  viewport.focus({ preventScroll: true });
  if (!play.disabled) {
    if (settings['start-paused'] === true) pause();
    else resume();
  }

  return () => {
    pause();
    listeners.abort();
    size.disconnect();
    content.disconnect();
    const restoreFocus = dock.contains(document.activeElement);
    dock.remove();
    article.classList.remove('lode-auto-scroll-mirrored');
    viewport.removeAttribute('data-lode-auto-scroll-reading');
    if (restoreFocus && viewport.isConnected) viewport.focus({ preventScroll: true });
  };
}

export function activate(api) {
  const messages = catalogs[api.settings?.language] ?? {};
  const t = source => messages[source] || source;
  const key = 'lode.plugin.auto-scroll-reading.v1.' + JSON.stringify(api.project);
  const preferences = loadPreferences(key);
  const savePreferences = () => {
    try { localStorage.setItem(key, JSON.stringify(preferences)); }
    catch { /* Keep the preferences for this activation if storage is unavailable. */ }
  };
  let session;
  const close = () => {
    const previous = session;
    session = undefined;
    previous?.dispose();
  };
  api.addStyle(controlsCss);
  api.onDispose(close);
  api.workspace.onPaneChange(({ focusedPane, panes }) => {
    if (!session) return;
    const pane = panes[focusedPane];
    if (session.pane !== focusedPane || session.path !== pane?.active || !readingView(pane.view)) close();
  });
  api.commands.register('start', {
    title: t('Start auto-scroll'),
    keywords: 'reading pace presentation teleprompter scroll wpm',
    available: ({ kind, view }) => kind !== 'note' ? null : readingView(view) || t('Switch to Read or Split view first.'),
    run({ kind, view, pane, path }) {
      if (kind !== 'note' || !readingView(view) || !path) return;
      const target = readingTarget(api.document, path);
      if (!target) throw new Error(t('Open the full note in Read or Split view to start auto-scroll.'));
      close();
      session = { pane, path, dispose: startReading(target, preferences, api.settings ?? {}, savePreferences, close, t) };
    },
  });
}
