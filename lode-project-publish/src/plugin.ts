import { t } from './translate.js';
import { mount, unmount } from 'svelte';
import type { ProjectPublishApi } from './host';
import { browserPreview } from './preview';
import { livePublisher } from './publish-live';
import Profiles from './Profiles.svelte';
import VaultPublish from './VaultPublish.svelte';

export function activate(api: ProjectPublishApi) {
  if (!api.projectPublish || !api.projectFiles || !api.notes) throw new Error(t('Update Lode and allow project read access to use Project Publish.'));
  const preview = browserPreview(api);
  const live = api.platform === 'desktop' ? livePublisher(api) : undefined;

  async function open(initialNote?: string) {
    await api.dialogs.open({
      title: t('Project Publish'),
      mount(root, { close }) {
        const component = mount(VaultPublish, { target: root, props: { api, initialNote, preview, live, close } });
        return () => { void unmount(component); };
      },
    });
  }
  if (live) {
    api.commands.register('stop-live-publishing', {
      title: t('Stop live publishing'),
      keywords: 'website stop',
      available: () => live.running ? true : null,
      run: live.stop,
    });
  }

  api.commands.register('publish-project', {
    title: t('Publish project as website'),
    keywords: 'export static HTML notes wiki links backlinks searchable site',
    run: () => open(),
  });
  api.commands.register('preview-note', {
    title: t('Open Publish preview for current note'),
    keywords: 'review export website active note',
    available: ({ kind, path }) => kind === 'note' && !!path ? true : null,
    run: ({ path }) => open(path ?? undefined),
  });
  if (preview) {
    api.commands.register('reopen-live-preview', {
      title: t('Reopen Publish live preview in browser'),
      keywords: 'website localhost',
      available: () => preview.running ? true : null,
      run: preview.open,
    });
    api.commands.register('stop-live-preview', {
      title: t('Stop Publish live preview'),
      keywords: 'website localhost stop close',
      available: () => preview.running ? true : null,
      run: preview.stop,
    });
  }
  api.settingsPages.register('profiles', {
    title: t('Export profiles'),
    mount(root) {
      const component = mount(Profiles, { target: root, props: { api } });
      return () => { void unmount(component); };
    },
  });
}
