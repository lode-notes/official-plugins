import { t } from '../translate.js';
import { mount, unmount } from 'svelte';
import type { ProjectHost } from '../../../shared/project-host';
import ReadingHighlightSync from './ReadingHighlightSync.svelte';
import { ReadingHighlightSession } from './session.svelte';

export function activateHighlights(api: ProjectHost) {
  const { notes, projectFiles } = api;
  const openNote = notes?.open;
  if (!notes?.merge || !openNote || !projectFiles) return;
  const session = new ReadingHighlightSession(api.project, projectFiles, notes.merge);

  api.commands.register('open-highlight-sync', {
    title: t('Open Reading Highlight Sync'),
    keywords: 'KOReader ebook e-reader book article highlights annotations JSON folder import',
    async run() {
      await api.dialogs.open({ title: t('Reading Highlight Sync'), mount(root, { close }) {
        const component = mount(ReadingHighlightSync, { target: root, props: {
          session, onopen: async (path) => { if (await openNote(path)) close(); },
        } });
        return () => { void unmount(component); };
      } });
    },
  });
  api.settingsPages.register('highlights', { title: t('Reading Highlight Sync settings'), mount(root) {
    const component = mount(ReadingHighlightSync, { target: root, props: { session } });
    return () => { void unmount(component); };
  } });
  return session;
}
