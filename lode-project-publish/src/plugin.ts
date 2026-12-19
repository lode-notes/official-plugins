import { mount, unmount } from 'svelte';
import type { ProjectPublishApi } from './host';
import { loadProfiles } from './profiles';
import Profiles from './Profiles.svelte';
import VaultPublish from './VaultPublish.svelte';

export function activate(api: ProjectPublishApi) {
  if (!api.projectPublish || !api.projectFiles || !api.notes) throw new Error('Update Lode and allow project read access to use Project Publish.');

  async function open(initialNote?: string) {
    await api.dialogs.open({
      title: 'Project Publish',
      mount(root) {
        const component = mount(VaultPublish, { target: root, props: { api, initialNote, profiles: loadProfiles(api.project) } });
        return () => { void unmount(component); };
      },
    });
  }

  api.commands.register('publish-project', {
    title: 'Publish project as website',
    keywords: 'export static HTML notes wiki links backlinks searchable site',
    run: () => open(),
  });
  api.commands.register('preview-note', {
    title: 'Open Publish preview for current note',
    keywords: 'review export website active note',
    available: ({ kind, path }) => kind === 'note' && !!path ? true : null,
    run: ({ path }) => open(path ?? undefined),
  });
  api.settingsPages.register('profiles', {
    title: 'Export profiles',
    mount(root) {
      const component = mount(Profiles, { target: root, props: { api } });
      return () => { void unmount(component); };
    },
  });
}
