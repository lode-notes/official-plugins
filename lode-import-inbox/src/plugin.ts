import { t } from './translate.js';
import { activateLibrary } from './library.js';
import { mount, unmount } from 'svelte';
import type { ProjectHost } from '../../shared/project-host';
import ImportInbox from './ImportInbox.svelte';
import InboxConfiguration from './InboxConfiguration.svelte';
import { InboxSession } from './session.svelte';
import { activateHighlights } from './highlights/plugin';
import type { SavedMounts } from './external-source';
import { activate as activateLooseFiles } from './loose-files/webview.js';
import { activateScanner, type ScannerHost } from './scanner/plugin';

export function activate(api: ProjectHost & ScannerHost & { files?: { mounts?: SavedMounts } }) {
  const { notes, projectFiles, conversion } = api;
  const openNote = notes?.open;
  if (!notes || !openNote || !projectFiles || !conversion) throw new Error(t('Update Lode to use Import Inbox.'));
  const session = new InboxSession(api.project, projectFiles, conversion, notes,
    api.platform === 'desktop' ? api.files?.mounts : undefined);
  const highlights = activateHighlights(api);

  api.commands.register('open-inbox', {
    title: t('Open Import Inbox'),
    keywords: 'watched folder downloads scanner file import OCR PDF metadata batch duplicate retry',
    async run() {
      await api.dialogs.open({ title: t('Import Inbox'), mount(root, { close }) {
        const component = mount(ImportInbox, { target: root, props: {
          session, platform: api.platform, onopen: async (path) => { if (await openNote(path)) close(); },
        } });
        return () => { void unmount(component); };
      } });
    },
  });
  api.settingsPages.register('preferences', { title: t('Import Inbox settings'), mount(root) {
    const component = mount(InboxConfiguration, { target: root, props: { session, showRules: true } });
    return () => { void unmount(component); };
  } });
  activateLibrary(api);
  activateLooseFiles(api);
  activateScanner(api);
  const unwatch = notes.watchIndex((index) => {
    session.setIndex(index);
    highlights?.setIndex(index);
  });
  highlights?.start();
  session.start();
  return () => { unwatch(); session.stop(); highlights?.stop(); };
}
