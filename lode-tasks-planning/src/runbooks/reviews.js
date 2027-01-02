import { t } from '../translate.js';
import { isMap, isScalar, parseDocument } from 'yaml';
import { reviewDay, reviewSchedule } from '../../../shared/note-review.mjs';

function reviewHeader(markdown) {
  const open = /^\uFEFF?---[ \t]*(\r?\n)/.exec(markdown);
  if (!open) return;
  const start = open[0].length;
  const closing = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(markdown.slice(start));
  if (!closing) return;
  const end = start + closing.index;
  const doc = parseDocument(markdown.slice(start, end));
  if (doc.errors.length || !isMap(doc.contents)) return;
  const get = (key) => {
    const value = doc.get(key, true);
    return isScalar(value) && !value.tag ? value.value : undefined;
  };
  const owner = get('owner');
  return { doc, start, end, newline: open[1], owner: typeof owner === 'string' ? owner.trim() : '',
    interval: get('review-interval'), lastReviewed: get('last-reviewed') };
}

export function markReviewed(markdown, today = reviewDay()) {
  const header = reviewHeader(markdown);
  if (!header || !reviewSchedule(header.interval, header.lastReviewed, today)) {
    throw new Error(t('Set review-interval to a whole number from 1 to 36500 in the note’s frontmatter.'));
  }
  if (header.lastReviewed === today) return markdown;
  header.doc.set('last-reviewed', today);
  return markdown.slice(0, header.start) + header.doc.toString().replaceAll('\n', header.newline) + markdown.slice(header.end);
}

export function registerReviews(api) {
  if (!api.notes || !api.workspace?.registerWidget) return;
  const window = api.document.defaultView;
  async function review(path) {
    const source = await api.notes.read(path);
    const next = markReviewed(source);
    if (next !== source) await api.notes.update(path, source, next);
  }

  api.commands.register('mark-reviewed', {
    title: t('Mark reviewed'),
    keywords: 'verify note runbook review date',
    available: ({ kind }) => kind === 'note' ? true : null,
    run: ({ path }) => review(path),
  });
  api.bases.registerFormula('review-status', ([interval, lastReviewed]) =>
    reviewSchedule(interval, lastReviewed)?.status ?? null);
  api.bases.registerFormula('review-due', ([interval, lastReviewed]) =>
    reviewSchedule(interval, lastReviewed)?.due ?? null);

  api.workspace.registerWidget('note', (root, { path, signal }) => {
    const document = root.ownerDocument;
    const banner = document.createElement('aside');
    const label = document.createElement('span');
    const error = document.createElement('span');
    error.setAttribute('role', 'status');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t('Mark reviewed');
    banner.append(label, button, error);
    let header;
    function render() {
      const schedule = header && reviewSchedule(header.interval, header.lastReviewed);
      if (api.settings?.['show-review-banner'] === false || !schedule || schedule.status === 'Current') {
        banner.remove();
        return;
      }
      label.textContent = [
        schedule.due ? t('Review overdue. Due {date}.', { date: schedule.due }) : t('This note needs review.'),
        header.owner ? t('Owner: {owner}.', { owner: header.owner }) : '',
      ].filter(Boolean).join(' ');
      if (!banner.parentNode) root.append(banner);
    }
    button.addEventListener('click', async () => {
      button.disabled = true;
      error.textContent = '';
      try { await review(path); }
      catch (failure) { error.textContent = failure instanceof Error ? failure.message : String(failure); }
      finally { button.disabled = false; }
    }, { signal });
    let previous;
    const onIndex = ({ documents }) => {
      const source = documents.find((doc) => doc.path === path)?.source;
      if (source === previous) return;
      previous = source;
      header = source === undefined ? undefined : reviewHeader(source);
      render();
    };
    let stopIndex;
    try { stopIndex = api.notes.watchIndex(onIndex); }
    catch { return; } // The project may not grant note reads.
    root.classList.add('lode-review-widget');
    const stopSettings = api.onSettingsChange?.(render);
    const interval = window.setInterval(render, 60_000);
    return () => {
      stopIndex();
      stopSettings?.();
      window.clearInterval(interval);
      root.classList.remove('lode-review-widget');
      banner.remove();
    };
  });
  api.addStyle(`
    .note-plugin-actions:has(> .lode-review-widget):not(:has(> :not(.lode-review-widget:empty))) { display: none; }
    .lode-review-widget aside {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: .35em .75em;
      border-inline-start: 3px solid var(--accent);
      padding: .35em .65em;
      overflow-wrap: anywhere;
    }
    .lode-review-widget [role=status]:empty { display: none; }
    @media (pointer: coarse), (max-width: 480px) {
      .lode-review-widget button { min-height: 44px; }
    }
  `);
}
