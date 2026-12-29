import { mount, unmount } from 'svelte';
import type { ProjectHost } from '../../shared/project-host';
import ImportInbox from './ImportInbox.svelte';
import InboxConfiguration from './InboxConfiguration.svelte';
import { InboxSession } from './session.svelte';
import type { SavedMounts } from './external-source';
import { activate as activateLooseFiles } from './loose-files/webview.js';
import { activateScanner, type ScannerHost } from './scanner/plugin';
import EmailImport from './EmailImport.svelte';

export function activate(api: ProjectHost & ScannerHost & { files?: { mounts?: SavedMounts } }) {
  const { notes, projectFiles, conversion } = api;
  const openNote = notes?.open;
  if (!notes || !openNote || !projectFiles || !conversion) throw new Error('Update Lode to use Import Inbox.');
  const session = new InboxSession(api.project, projectFiles, conversion, notes,
    api.platform === 'desktop' ? api.files?.mounts : undefined);
  const unwatch = notes.watchIndex((index) => session.setIndex(index));
  session.start();

  api.commands.register('open-inbox', {
    title: 'Open Import Inbox',
    keywords: 'watched folder downloads scanner file import OCR PDF metadata batch duplicate retry',
    async run() {
      await api.dialogs.open({ title: 'Import Inbox', mount(root, { close }) {
        const component = mount(ImportInbox, { target: root, props: {
          session, platform: api.platform, onopen: async (path) => { if (await openNote(path)) close(); },
        } });
        return () => { void unmount(component); };
      } });
    },
  });
  let settings = api.settings;
  const unwatchSettings = api.onSettingsChange?.((values) => { settings = values; });
  api.commands.register('import-email', {
    title: 'Import email from file',
    keywords: 'eml email message attachments subject route offline',
    async run() {
      await api.dialogs.open({ title: 'Import email from file', mount(root, { signal, close }) {
        const component = mount(EmailImport, { target: root, props: {
          settings, signal, projectFiles, onopen: async (path) => { if (await openNote(path)) close(); },
        } });
        return () => { void unmount(component); };
      } });
    },
  });
  api.settingsPages.register('preferences', { title: 'Import Inbox settings', mount(root) {
    const component = mount(InboxConfiguration, { target: root, props: { session, showRules: true } });
    return () => { void unmount(component); };
  } });
  activateLooseFiles(api);
  activateScanner(api);
  return () => { unwatchSettings?.(); unwatch(); session.stop(); };
}
