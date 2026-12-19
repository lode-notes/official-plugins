<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { ProjectPublishApi } from './host';
  import { loadProfiles, saveProfiles, updateProfile, type PublishProfile } from './profiles';

  let { api }: { api: ProjectPublishApi } = $props();
  const project = untrack(() => api.project);
  let profiles = $state.raw(loadProfiles(project));
  let editing = $state('');
  let profile = $state<PublishProfile>({ name: '', title: '', notes: [], images: true });
  let noteQuery = $state('');
  let notes = $state.raw<readonly { path: string }[]>([]);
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
      status = 'Settings saved.';
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    }
  }
</script>

<form class="plugin-fields" onsubmit={(event) => {
  event.preventDefault();
  write((current) => updateProfile(current, editing, profile), profile.name.trim());
}}>
  <label>Export profile <select value={editing} onchange={(event) => edit(profiles.find(({ name }) => name === event.currentTarget.value))}>
    <option value="">New profile</option>
    {#each profiles as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
  </select></label>
  <label>Profile name <input required maxlength="80" bind:value={profile.name} /></label>
  <label>Website title <input maxlength="160" bind:value={profile.title} /></label>
  <label><input type="checkbox" bind:checked={profile.images} /> Include referenced local images</label>
  <label>Find notes to include <input type="search" bind:value={noteQuery} /></label>
  <fieldset class="note-choices">
    <legend>Notes to publish ({profile.notes.length})</legend>
    {#each notes.filter(({ path }) => path.toLowerCase().includes(noteQuery.trim().toLowerCase())) as { path } (path)}
      <label><input type="checkbox" checked={profile.notes.includes(path)} onchange={(event) => {
        profile.notes = event.currentTarget.checked ? [...profile.notes, path] : profile.notes.filter((note) => note !== path);
      }} /> {path}</label>
    {/each}
  </fieldset>
  {#if status}<p role="status">{status}</p>{/if}
  {#if error}<p role="alert" class="modal-error">{error}</p>{/if}
  <div class="actions">
    <button type="submit" class="primary">Save profile</button>
    {#if editing}<button type="button" class="secondary" onclick={() => write((current) => current.filter(({ name }) => name !== editing))}>Remove profile</button>{/if}
  </div>
</form>

<style>
  .plugin-fields { display: grid; gap: 8px; }
  .note-choices { max-height: 32vh; overflow: auto; }
  .note-choices label { display: block; }
</style>
