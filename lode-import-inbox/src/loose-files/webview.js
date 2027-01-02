import { t } from '../translate.js';
import { mountBrowser } from './browser.js';
import { readPreferences, writePreferences } from './preferences.js';
import { styles } from './styles.js';

const viewId = 'folder-browser';

export function activate(api) {
  if (api.platform !== 'desktop' || !api.files?.mounts) return;
  const { workspace } = api;
  const preferences = readPreferences(api.project);
  const history = { entries: [preferences.location], index: 0 };
  const save = () => writePreferences(api.project, preferences);
  let wasOpen = false;
  let opening;
  let restore = preferences.open && api.windows.current().kind !== 'file';

  api.addStyle(styles);
  workspace.registerViewType(viewId, {
    title: t('Loose Files'),
    create: () => ({
      mount: (root, signal) => mountBrowser(root, { api, signal, history, preferences, save }),
    }),
  });

  async function openBeside(restoreFocus) {
    const [existing] = workspace.getViews(viewId);
    if (existing) return existing.focus();
    const state = workspace.getPanes();
    const editor = state.focusedPane;
    let target = state.panes.findIndex((pane, index) => index !== editor && !pane.tabs.length);
    let added = false;
    if (target < 0) {
      target = await workspace.splitPane(editor, 'horizontal', 0.68);
      if (target === null) return false;
      added = true;
    }
    const opened = !!await workspace.createView(viewId, { pane: target });
    if (!opened && added) await workspace.closePane(target);
    if (opened && restoreFocus) await workspace.focusPane(editor);
    return opened;
  }

  function open(restoreFocus = false) {
    opening ??= openBeside(restoreFocus).finally(() => { opening = undefined; });
    return opening;
  }

  workspace.onPaneChange(() => {
    const openInWorkspace = workspace.getViews(viewId).length > 0;
    if (openInWorkspace !== wasOpen) {
      wasOpen = openInWorkspace;
      preferences.open = openInWorkspace;
      save();
    }
    if (restore) {
      restore = false;
      if (!openInWorkspace) queueMicrotask(() => { if (!api.signal.aborted) void open(true).catch(() => {}); });
    }
  });
  api.commands.register('browse-folder', {
    title: t('Browse folder beside editor'),
    keywords: 'loose files external directory mounts',
    async run() {
      if (!await open()) throw new Error(t('Could not open the Loose Files pane. Try closing an unused pane.'));
    },
  });
}
