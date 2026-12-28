import { mount, unmount } from 'svelte';
import type { ProjectGitApi } from './host';
import VaultGit from './VaultGit.svelte';

export function activate(api: ProjectGitApi) {
  const host = api.projectGit;
  if (!host) throw new Error('Update Lode and allow project read access to use Project Git.');
  const schedule = host.createSchedule?.();

  async function open(notePath?: string, initialMode?: 'changes' | 'history') {
    if (notePath && initialMode === 'changes' && !await host.prepareDiff(notePath)) return;
    await host.openDialog({
      title: 'Project Git',
      mount(root, { signal }) {
        const settings = api.settings;
        const component = mount(VaultGit, { target: root, props: {
          host, schedule, notes: api.notes, signal, notePath,
          initialMode: initialMode ?? (settings['start-view'] === 'History' ? 'history' : 'changes'),
          wrapDiffs: settings['wrap-diffs'] === true,
        } });
        return () => { void unmount(component); };
      },
    });
  }

  api.commands.register('vault-git', {
    title: 'Open Project Git',
    keywords: 'version control history changes diff commit stage sync fetch pull push',
    run: () => open(),
  });
  for (const [id, title, mode] of [
    ['git-note-diff', 'Open Git diff for current note', 'changes'],
    ['git-note-history', 'Open Git history for current note', 'history'],
  ] as const) {
    api.commands.register(id, {
      title, keywords: 'git version control current note',
      available: ({ kind, path }) => kind === 'note' && path ? true : null,
      run: ({ path }) => path ? open(path, mode) : Promise.resolve(),
    });
  }
}
