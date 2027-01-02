import { t } from '../translate.js';
import { registerReviews } from './reviews.js';

const runbooks = (() => {
  'use strict';

  const storagePrefix = 'lode-tools.runbooks.v1:';
  const maximumDuration = 24 * 60 * 60 * 1000;

  function durationMs(text) {
    const units = /^(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?$/iu.exec(text);
    if (!units) return 0;
    const [, hours = '0', minutes = '0', seconds = '0'] = units;
    const milliseconds = ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
    return milliseconds > 0 && milliseconds <= maximumDuration ? milliseconds : 0;
  }

  function parseRunbook(text) {
    if (text.length > 16 * 1024) throw new Error(t('The runbook exceeds 16,384 characters.'));
    const lines = text.split(/\r?\n/u).map((line, index) => ({ text: line.trim(), number: index + 1 }))
      .filter((line) => line.text);
    const [first, heading, ...items] = lines;
    const id = /^id:\s*([a-z0-9][a-z0-9-]{0,47})$/u.exec(first?.text ?? '')?.[1];
    if (!id) throw new Error(t('Start with an ID such as “id: release-checks”.'));
    if (!heading || /^[-*+]\s/u.test(heading.text)) throw new Error(t('Add a title on the line after the ID.'));
    if (!items.length || items.length > 100) throw new Error(t('Include 1–100 checklist steps.'));

    const steps = items.map(({ text: line, number }) => {
      const item = /^- \[([ xX])\]\s+(.+)$/u.exec(line);
      if (!item) throw new Error(t('Line {number}: start a step with “- [ ]” or “- [x]”.', { number }));
      const separator = item[2].indexOf('|');
      const label = (separator === -1 ? item[2] : item[2].slice(0, separator)).trim();
      if (!label) throw new Error(t('Line {number}: enter a step label before the timer.', { number }));
      const duration = separator === -1 ? 0 : durationMs(item[2].slice(separator + 1).trim());
      if (separator !== -1 && !duration) throw new Error(t('Line {number}: use a timer from 1s to 24h, such as “5m 30s”.', { number }));
      return { label, duration, checked: item[1] !== ' ' };
    });
    return { id, title: heading.text, steps };
  }

  function initialStates(steps) {
    return steps.map(({ checked }) => ({ checked, timer: null }));
  }

  function readStates(raw, definition, steps) {
    let saved;
    try { saved = JSON.parse(raw); } catch { return initialStates(steps); }
    if (saved?.definition !== definition || !Array.isArray(saved.states) || saved.states.length !== steps.length) {
      return initialStates(steps);
    }
    return steps.map((step, index) => {
      const state = saved.states[index];
      let timer = null;
      if (step.duration && Number.isSafeInteger(state?.timer?.deadline) && state.timer.deadline > 0) {
        timer = { deadline: state.timer.deadline };
      } else if (step.duration && Number.isSafeInteger(state?.timer?.remaining) &&
        state.timer.remaining > 0 && state.timer.remaining <= step.duration) {
        timer = { remaining: state.timer.remaining };
      }
      return { checked: typeof state?.checked === 'boolean' ? state.checked : step.checked, timer };
    });
  }

  function timerView(timer, duration, now) {
    if (!timer) return { status: 'Ready', action: 'Start', remaining: duration };
    if (timer.remaining !== undefined) return { status: 'Paused', action: 'Resume', remaining: timer.remaining };
    const remaining = Math.max(0, Math.min(duration, timer.deadline - now));
    return remaining
      ? { status: 'Running', action: 'Pause', remaining }
      : { status: 'Time’s up', action: 'Restart', remaining: 0 };
  }

  function toggleTimer(timer, duration, now) {
    const { action, remaining } = timerView(timer, duration, now);
    if (action === 'Pause') return { remaining };
    return { deadline: now + (action === 'Resume' ? remaining : duration) };
  }

  function clock(milliseconds) {
    const seconds = Math.ceil(milliseconds / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    const tail = String(seconds % 60).padStart(2, '0');
    return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${tail}` : `${minutes}:${tail}`;
  }

  function runStorage(window) {
    const listeners = new Map();
    // If local storage is unavailable, keep the current run usable until deactivation.
    const temporary = new Map();
    const notify = (key) => {
      for (const listener of listeners.get(key) ?? []) listener();
    };
    const onStorage = ({ key }) => {
      if (key === null) {
        for (const activeKey of listeners.keys()) notify(activeKey);
      } else if (key.startsWith(storagePrefix)) notify(key);
    };
    window.addEventListener('storage', onStorage);
    return {
      read(key) {
        if (temporary.has(key)) return { raw: temporary.get(key), temporary: true };
        try { return { raw: window.localStorage.getItem(key), temporary: false }; }
        catch { return { raw: null, temporary: true }; }
      },
      write(key, raw) {
        try {
          if (raw === null) window.localStorage.removeItem(key);
          else window.localStorage.setItem(key, raw);
          temporary.delete(key);
        } catch { temporary.set(key, raw); }
        notify(key);
      },
      subscribe(key, listener) {
        const group = listeners.get(key) ?? new Set();
        group.add(listener);
        listeners.set(key, group);
        return () => {
          group.delete(listener);
          if (!group.size) listeners.delete(key);
        };
      },
      dispose() { window.removeEventListener('storage', onStorage); },
    };
  }

  const styles = `
    .lode-runbook {
      border: 1px solid var(--line, currentColor);
      border-radius: var(--lode-panel-radius, .5rem);
      padding: .75em 1em;
      margin-block: .75em;
      overflow-wrap: anywhere;
    }
    .lode-runbook-header, .lode-runbook-timer {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: .35em .75em;
    }
    .lode-runbook-header strong { margin-inline-end: auto; }
    .lode-runbook-items { margin-block: .5em 0; padding-inline-start: 1.5em; }
    .lode-runbook-items label { display: inline-flex; align-items: baseline; gap: .4em; }
    .lode-runbook-items input[type=checkbox] { flex: none; margin: 0; accent-color: var(--accent); }
    .lode-runbook-strike-completed input:checked + span { text-decoration: line-through; }
    .lode-runbook-timer { margin-inline-start: 1.4em; }
    .lode-runbook-clock { font-variant-numeric: tabular-nums; min-inline-size: 7ch; }
    .lode-runbook button {
      font: inherit;
      padding: .15em .55em;
      border: 1px solid var(--line, currentColor);
      border-radius: var(--lode-control-radius, .25rem);
      background: var(--surface, transparent);
      color: inherit;
    }
    .lode-runbook button:hover:enabled { background: var(--highlight, transparent); }
    .lode-runbook button:disabled { opacity: .55; }
    @media (pointer: coarse), (max-width: 480px) {
      .lode-runbook { padding: .5em; }
      .lode-runbook-items label { display: flex; align-items: center; min-height: 44px; }
      .lode-runbook-items input[type=checkbox] { width: 20px; height: 20px; }
      .lode-runbook-timer { margin-inline-start: 0; align-items: center; }
      .lode-runbook-timer [role=status]:empty { display: none; }
      .lode-runbook button { min-height: 44px; }
    }
  `;

  function mountCard(source, runbook, storage, key, signal, api) {
    const document = source.ownerDocument;
    const window = document.defaultView;
    const make = (tag, text) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const button = (text) => Object.assign(make('button', text), { type: 'button' });
    const { title, steps } = runbook;
    const definition = JSON.stringify(steps);
    const card = make('section');
    card.setAttribute('aria-label', title);
    const header = make('div');
    header.className = 'lode-runbook-header';
    const progress = make('span');
    progress.setAttribute('role', 'status');
    const reset = button(t('Reset run'));
    reset.addEventListener('click', () => storage.write(key, null), { signal });
    header.append(make('strong', title), progress, reset);
    const items = make('ol');
    items.className = 'lode-runbook-items';
    const warning = make('small', t('Progress can only be kept while Runbooks is active in this window.'));
    warning.setAttribute('role', 'status');
    card.append(header, items, warning);
    // Live Preview treats other clicks on the rendered block as a request to edit its source.
    card.addEventListener('click', (event) => {
      if (event.target.closest('label, button')) event.stopPropagation();
    }, { signal });

    function changeStep(index, change) {
      const states = readStates(storage.read(key).raw, definition, steps);
      change(states[index]);
      storage.write(key, JSON.stringify({ definition, states }));
    }

    const rows = steps.map(({ label, duration }, index) => {
      const row = make('li');
      const wrapper = make('label');
      const checkbox = Object.assign(make('input'), { type: 'checkbox' });
      wrapper.append(checkbox, make('span', label));
      row.append(wrapper);
      items.append(row);
      checkbox.addEventListener('change', () => {
        changeStep(index, (state) => { state.checked = checkbox.checked; });
      }, { signal });
      if (!duration) return { checkbox };

      const controls = make('div');
      controls.className = 'lode-runbook-timer';
      const time = make('span');
      time.className = 'lode-runbook-clock';
      time.setAttribute('role', 'timer');
      time.setAttribute('aria-label', t('Countdown for {label}', { label }));
      const status = make('span');
      status.setAttribute('role', 'status');
      const toggle = button();
      toggle.addEventListener('click', () => {
        changeStep(index, (state) => { state.timer = toggleTimer(state.timer, duration, Date.now()); });
      }, { signal });
      const resetTimer = button(t('Reset timer'));
      resetTimer.setAttribute('aria-label', t('Reset timer for {label}', { label }));
      resetTimer.addEventListener('click', () => {
        changeStep(index, (state) => { state.timer = null; });
      }, { signal });
      controls.append(time, status, toggle, resetTimer);
      row.append(controls);
      return { checkbox, time, status, toggle, resetTimer };
    });

    let states;
    let interval;
    function updateTimers() {
      const now = Date.now();
      let running = false;
      rows.forEach(({ time, status, toggle, resetTimer }, index) => {
        if (!time) return;
        const { timer } = states[index];
        const { label, duration } = steps[index];
        const view = timerView(timer, duration, now);
        const display = clock(view.remaining);
        if (time.textContent !== display) time.textContent = display;
        const statusLabel = t(view.status);
        const actionLabel = t(view.action);
        if (status.textContent !== statusLabel) status.textContent = statusLabel;
        if (toggle.textContent !== actionLabel) toggle.textContent = actionLabel;
        toggle.setAttribute('aria-label', t('{action} timer for {label}', { action: actionLabel, label }));
        resetTimer.disabled = !timer;
        if (view.status === 'Running') running = true;
      });
      if (running && interval === undefined) interval = window.setInterval(updateTimers, 250);
      if (!running && interval !== undefined) {
        window.clearInterval(interval);
        interval = undefined;
      }
    }

    function refresh() {
      const saved = storage.read(key);
      states = readStates(saved.raw, definition, steps);
      rows.forEach(({ checkbox }, index) => { checkbox.checked = states[index].checked; });
      const complete = states.filter(({ checked }) => checked).length;
      const count = t('{complete}/{total} complete', { complete, total: steps.length });
      if (progress.textContent !== count) progress.textContent = count;
      warning.hidden = !saved.temporary;
      updateTimers();
    }

    const hidden = source.hidden;
    function displaySettings(settings) {
      card.className = settings?.['strike-completed'] === true ? 'lode-runbook lode-runbook-strike-completed' : 'lode-runbook';
      progress.hidden = settings?.['show-progress'] === false;
    }
    displaySettings(api.settings);
    const stopSettings = api.onSettingsChange?.(displaySettings);
    const unsubscribe = storage.subscribe(key, refresh);
    refresh();
    source.hidden = true;
    source.after(card);
    return () => {
      stopSettings?.();
      unsubscribe();
      window.clearInterval(interval);
      card.remove();
      source.hidden = hidden;
    };
  }

  function activate(api) {
    registerReviews(api);
    const storage = runStorage(api.document.defaultView);
    api.onDispose(storage.dispose);
    api.addStyle(styles);
    const mount = (root, { path, signal }) => {
      if (signal.aborted) return;
      const cleanup = [];
      const scope = root.closest('[data-embed-path]');
      for (const code of root.querySelectorAll('pre > code.language-lode-runbook')) {
        if (code.closest('[data-embed-path]') !== scope) continue;
        let runbook;
        try { runbook = parseRunbook(code.textContent); }
        catch (error) {
          const hint = code.ownerDocument.createElement('p');
          hint.textContent = t('Runbooks: {reason}', { reason: error.message });
          code.parentElement.before(hint);
          cleanup.push(() => hint.remove());
          continue;
        }
        const key = storagePrefix + JSON.stringify([api.project, path, runbook.id]);
        cleanup.push(mountCard(code.parentElement, runbook, storage, key, signal, api));
      }
      return () => cleanup.forEach((dispose) => dispose());
    };
    api.markdown.registerRenderHook('reading', mount);
    api.markdown.registerRenderHook('live-preview', mount);
  }

  return { activate };
})();

export const { activate } = runbooks;
