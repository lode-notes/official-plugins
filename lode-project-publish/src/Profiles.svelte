<script lang="ts">
  import { t } from './translate.js';
  import { onDestroy, untrack } from 'svelte';
  import type { ProjectPublishApi } from './host';
  import { loadProfiles, saveProfiles, updateProfile, type PublishProfile } from './profiles';
  import { parseRedirects, parseSidebar } from './navigation';

  let { api }: { api: ProjectPublishApi } = $props();
  const project = untrack(() => api.project);
  let profiles = $state.raw(loadProfiles(project));
  let editing = $state('');
  let profile = $state<PublishProfile>({ name: '', title: '', notes: [], images: true });
  let noteQuery = $state('');
  let notes = $state.raw<readonly { path: string }[]>([]);
  const available = $derived(new Set(notes.map(({ path }) => path)));
  const choices = $derived([...new Set([...available, ...profile.notes])]
    .filter((path) => path.toLowerCase().includes(noteQuery.trim().toLowerCase())));
  let status = $state('');
  let error = $state('');

  onDestroy(untrack(() => api.notes.watchIndex((index) => { notes = index.notes; })));

  function edit(item?: PublishProfile) {
    editing = item?.name ?? '';
    profile = item ? { ...item, notes: [...item.notes] } : { name: '', title: '', notes: [], images: true };
  }

  function write(change: (current: PublishProfile[]) => PublishProfile[], next?: string) {
    status = error = '';
    try {
      const values = change(loadProfiles(project));
      saveProfiles(project, values);
      profiles = values;
      edit(values.find(({ name }) => name === next));
      status = t('Settings saved.');
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    }
  }
</script>

<form class="plugin-fields" onsubmit={(event) => {
  event.preventDefault();
  write((current) => {
    parseSidebar(profile.sidebar ?? '');
    parseRedirects(profile.redirects ?? '');
    return updateProfile(current, editing, profile);
  }, profile.name.trim());
}}>
  <label>{t('Export profile')} <select value={editing} onchange={(event) => edit(profiles.find(({ name }) => name === event.currentTarget.value))}>
    <option value="">{t('New profile')}</option>
    {#each profiles as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
  </select></label>
  <label>{t('Profile name')} <input required maxlength="80" bind:value={profile.name} /></label>
  <label>{t('Website title')} <input maxlength="160" bind:value={profile.title} /></label>
  <label><input type="checkbox" bind:checked={profile.images} /> {t('Include referenced local images')}</label>
  <label>{t('Find notes to include')} <input type="search" bind:value={noteQuery} /></label>
  <fieldset class="note-choices">
    <legend>{t('Notes to publish ({count})', { count: profile.notes.length })}</legend>
    {#each choices as path (path)}
      <label><input type="checkbox" checked={profile.notes.includes(path)} onchange={(event) => {
        profile.notes = event.currentTarget.checked ? [...profile.notes, path] : profile.notes.filter((note) => note !== path);
      }} /> {path}{available.has(path) ? '' : t(' (unavailable)')}</label>
    {/each}
  </fieldset>
  <label>{t('Website sidebar')}
    <textarea rows="6" spellcheck="false" bind:value={profile.sidebar} aria-describedby="publish-sidebar-help"
      placeholder={'Start here\n  Welcome | Home.md\n  Help | https://example.com/help\n@ Guides/\nGuides\n  First steps | Guides/First steps.md'}></textarea>
  </label>
  <p id="publish-sidebar-help" class="muted">{t('One item per line, in display order. Use a label for a heading or')} <code>Label | Folder/Note.md</code> {t('for a link. You can also link to an HTTP or HTTPS URL. Indent by two spaces for a submenu. Start a line with')} <code>@ Folder/</code> {t('to replace the sidebar there and in its subfolders. An empty override hides the sidebar.')}</p>
  <label>{t('Old URLs')}
    <textarea rows="3" spellcheck="false" bind:value={profile.redirects} aria-describedby="publish-redirect-help"
      placeholder="notes/old-url.html | Guides/First steps.md"></textarea>
  </label>
  <p id="publish-redirect-help" class="muted">{t('After moving a note, select its new path above and add')} <code>notes/old-url.html | New/Note.md</code>{t('. Use the actual filename from the old published URL, without the domain or site prefix.')}</p>
  {#if status}<p role="status">{status}</p>{/if}
  {#if error}<p role="alert" class="modal-error">{error}</p>{/if}
  <div class="actions">
    <button type="submit" class="primary">{t('Save profile')}</button>
    {#if editing}<button type="button" class="secondary" onclick={() => write((current) => current.filter(({ name }) => name !== editing))}>{t('Remove profile')}</button>{/if}
  </div>
</form>

<style>
  .plugin-fields { display: grid; gap: 8px; }
  .note-choices { max-height: 32vh; overflow: auto; }
  .note-choices label { display: block; }
  .plugin-fields textarea { display: block; width: 100%; resize: vertical; font-family: monospace; }
</style>
