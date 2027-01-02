import { t } from './translate.js';
import type { PluginProjectFiles, TrustedPluginContextV15 } from '@lode/plugin-sdk';
import { registerOfficeSearch } from './office-search';
import { renderRtf } from './rtf';
import styles from './style.css';

const fileLimit = 4 * 1024 * 1024;

export function activate(api: TrustedPluginContextV15) {
  if (api.platform !== 'desktop' || !api.projectFiles) return;
  const files = api.projectFiles;
  api.addStyle(styles);
  registerOfficeSearch(api, files);
  api.workspace.registerFileViewer('rtf', (root, { path, signal }) => {
    const reader = document.createElement('section');
    reader.className = 'lode-document-preview';
    const settings = api.settings;
    const zoom = settings['preview-zoom'];
    if (typeof zoom === 'string' && ['80%', '90%', '100%', '125%', '150%', '200%'].includes(zoom)) {
      reader.style.setProperty('--lode-document-preview-zoom', zoom);
    }
    reader.classList.toggle('lode-document-preview-wide', settings['page-width'] === 'Fill pane');
    const toolbar = document.createElement('header');
    const title = document.createElement('h2');
    title.dir = 'auto';
    title.textContent = path.split('/').at(-1) ?? path;
    const badge = document.createElement('span');
    badge.textContent = t('RTF · Read only');
    toolbar.append(title, badge);

    const scroll = document.createElement('div');
    scroll.className = 'lode-document-preview-scroll';
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', t('Document preview'));
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = t('Opening rich text…');
    scroll.append(status);
    reader.append(toolbar, scroll);
    root.replaceChildren(reader);

    void showDocument(files, path, signal, scroll, status);
  });
}

async function showDocument(files: PluginProjectFiles, path: string, signal: AbortSignal,
  scroll: HTMLElement, status: HTMLElement) {
  let bytes: Uint8Array;
  try {
    signal.throwIfAborted();
    const file = await files.stat(path);
    signal.throwIfAborted();
    if (file.size > fileLimit) {
      status.textContent = t('This file is larger than the 4 MiB preview limit.');
      return;
    }
    bytes = await files.read(file, fileLimit, signal);
  } catch {
    if (!signal.aborted) status.textContent = t('Could not read this file. Check that it exists and the plugin has attachment read access.');
    return;
  }

  try {
    signal.throwIfAborted();
    const page = await renderRtf(bytes);
    if (signal.aborted) return;
    if (!page.textContent?.trim() && !page.querySelector('img')) {
      status.textContent = t('This document has no content that can be previewed.');
      return;
    }
    scroll.replaceChildren(page);
  } catch {
    if (!signal.aborted) status.textContent = t('Could not preview this RTF. It may be damaged or use unsupported formatting.');
  }
}
