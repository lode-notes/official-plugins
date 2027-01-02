import { t } from './translate.js';
import type {
  PluginAttachmentDestination, PluginProjectFiles, PluginSettings, TrustedPluginDesktop,
} from '@lode/plugin-sdk';
import { extractOfficeText, type OfficeFormat, type OfficeLocation } from './office-text';

const formats = ['docx', 'xlsx', 'pptx'] as const;
const fileLimit = 32 * 1024 * 1024;

function label(location: OfficeLocation) {
  if (location.kind === 'cell') return `${location.sheet}!${location.address}`;
  return location.kind === 'paragraph'
    ? t('Paragraph {number}', { number: location.number })
    : t('Slide {number}', { number: location.number });
}

function locator(location: OfficeLocation) {
  if (location.kind === 'cell') return JSON.stringify(['cell', location.sheet, location.address]);
  return `${location.kind}:${location.number}`;
}

async function read(files: PluginProjectFiles, path: string, format: OfficeFormat, signal: AbortSignal) {
  signal.throwIfAborted();
  const file = await files.stat(path);
  if (file.size > fileLimit) throw new Error(t('Office file exceeds the scan limit'));
  const bytes = await files.read(file, fileLimit, signal);
  return extractOfficeText(bytes, format, signal);
}

function passage(text: string, range?: PluginAttachmentDestination) {
  const content = document.createElement('div');
  content.dir = 'auto';
  const from = range?.from ?? -1;
  const to = range?.to ?? -1;
  const match = Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to > from && to <= text.length;
  const start = match ? Math.max(0, from - 1000) : 0;
  const end = Math.min(text.length, start + 6000);
  if (start) content.append('…');
  if (match) {
    const mark = document.createElement('mark');
    const endMatch = Math.min(to, end);
    mark.textContent = text.slice(from, endMatch);
    content.append(text.slice(start, from), mark, text.slice(endMatch, end));
  } else {
    content.append(text.slice(start, end));
  }
  if (end < text.length) content.append('…');
  return content;
}

async function showMatch(root: HTMLElement, files: PluginProjectFiles, format: OfficeFormat, path: string,
  signal: AbortSignal, destination: PluginAttachmentDestination | undefined, context: number) {
  const reader = document.createElement('section');
  reader.className = 'lode-document-preview lode-office-match';
  const toolbar = document.createElement('header');
  const title = document.createElement('h2');
  title.textContent = path.split('/').at(-1) ?? path;
  title.dir = 'auto';
  const badge = document.createElement('span');
  badge.textContent = t('Search match · Read only');
  toolbar.append(title, badge);
  const scroll = document.createElement('div');
  scroll.className = 'lode-document-preview-scroll';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = t('Opening Office search match…');
  scroll.append(status);
  reader.append(toolbar, scroll);
  root.replaceChildren(reader);

  try {
    const blocks = await read(files, path, format, signal);
    signal.throwIfAborted();
    const target = blocks.findIndex(({ location }) => locator(location) === destination?.locator);
    if (target < 0) {
      status.textContent = t('This location has changed. Search again to find it.');
      return;
    }
    let selected: HTMLElement | undefined;
    const rows = document.createDocumentFragment();
    for (let index = Math.max(0, target - context); index < Math.min(blocks.length, target + context + 1); index++) {
      const { location, text } = blocks[index];
      const row = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = label(location);
      heading.dir = 'auto';
      row.append(heading, passage(text, index === target ? destination : undefined));
      if (index === target) {
        row.className = 'lode-office-match-current';
        row.tabIndex = -1;
        selected = row;
      }
      rows.append(row);
    }
    scroll.replaceChildren(rows);
    const focus = selected?.querySelector('mark') ?? selected;
    focus?.scrollIntoView?.({ block: 'center' });
    selected?.focus({ preventScroll: true });
  } catch {
    if (!signal.aborted) status.textContent = t('Could not open this location. Check that the file still exists and the plugin has attachment read access.');
  }
}

export function registerOfficeSearch(api: TrustedPluginDesktop, files: PluginProjectFiles) {
  const register = api.workspace.registerAttachmentSearch;
  if (!register) return;

  const active = new Map<OfficeFormat, () => void>();
  let settings = api.settings;
  const update = (values: PluginSettings) => {
    settings = values;
    for (const format of formats) {
      if (settings[`index-${format}`] === false) {
        active.get(format)?.();
        active.delete(format);
      } else if (!active.has(format)) {
        active.set(format, register(format, (root, { path, signal, destination }) => {
          const value = settings['office-match-context'];
          const context = value === 'Match only' ? 0 : value === 'Five passages' ? 5 : 2;
          void showMatch(root, files, format, path, signal, destination, context);
        }, async (path, signal) => {
          if (path.split('/').at(-1)?.startsWith('~$')) return [];
          const blocks = await read(files, path, format, signal);
          return blocks.map(({ location, text }) => ({ text, label: label(location), locator: locator(location) }));
        }));
      }
    }
  };
  update(settings);
  api.onSettingsChange?.(update);
}
