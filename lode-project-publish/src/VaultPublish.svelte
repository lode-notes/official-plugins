<script lang="ts">
  import { t } from './translate.js';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import type { ProjectPublishApi } from './host';
  import { loadProfiles, saveProfiles, updateProfile, type PublishProfile } from './profiles';
  import { readPublishNote, saveSite } from './export';
  import type { BrowserPreview } from './preview';
  import type { LivePublisher } from './publish-live';
  import { buildSite } from './site';
  import type { PublishedSite, PublishOptions } from './site';

  let { api, initialNote, preview, live, close }: {
    api: ProjectPublishApi; initialNote?: string; preview?: BrowserPreview; live?: LivePublisher; close: () => void;
  } = $props();
  const project = untrack(() => api.project);
  const host = untrack(() => api.projectPublish);
  const mobileApp = untrack(() => api.platform === 'mobile');
  let notes = $state.raw<readonly { path: string }[]>([]);
  let resolveIndex: () => void;
  const firstIndex = new Promise<void>((resolve) => { resolveIndex = resolve; });
  const unwatch = untrack(() => api.notes.watchIndex((index) => {
    notes = index.notes;
    resolveIndex();
  }));
  const message = (failure: unknown) => failure instanceof Error ? failure.message : String(failure);
  const controller = new AbortController();
  const { signal } = controller;
  onDestroy(() => {
    unwatch();
    controller.abort();
    resolveIndex();
  });

  let title = $state('');
  let query = $state('');
  let selection = $state.raw(untrack(() => new Set(initialNote ? [initialNote] : [])));
  let includeImages = $state(untrack(() => api.settings?.['include-images'] !== false));
  const includeBacklinks = untrack(() => api.settings?.['include-backlinks'] !== false);
  const includeReviewBanners = untrack(() => api.settings?.['include-review-banners'] !== false);
  const automaticGlossaryLinks = untrack(() => api.settings?.['automatic-glossary-links'] === true);
  const expandSubmenus = untrack(() => api.settings?.['expand-submenus'] === true);
  const defaultLanguage = untrack(() => api.settings?.['default-language'] ?? '');
  const showLanguageSwitcher = untrack(() => api.settings?.['show-language-switcher'] !== false);
  let sidebar = $state('');
  let redirects = $state('');
  let busy = $state<'prepare' | 'write' | 'preview' | 'live'>();
  let livePath = $state('');
  let review = $state.raw<PublishedSite>();
  let reviewedOptions: PublishOptions;
  let output = $state('');
  let error = $state('');
  let profiles = $state.raw(loadProfiles(project));
  let namingProfile = $state(false);
  let profileName = $state('');
  let profileError = $state('');
  let profileStatus = $state('');
  let profileNameInput = $state<HTMLInputElement>();
  let profileButton = $state<HTMLButtonElement>();
  const visible = $derived(notes.filter(({ path }) => path.toLowerCase().includes(query.trim().toLowerCase())));
  const selected = $derived(notes.filter(({ path }) => selection.has(path)).map(({ path }) => path));

  function select(paths: string[], checked: boolean) {
    const next = new Set(selection);
    for (const path of paths) {
      if (checked) next.add(path);
      else next.delete(path);
    }
    selection = next;
  }

  function applyProfile(profile: PublishProfile) {
    title = profile.title;
    includeImages = profile.images;
    sidebar = profile.sidebar ?? '';
    redirects = profile.redirects ?? '';
    selection = new Set(profile.notes);
    query = '';
    error = '';
  }

  async function openProfileForm() {
    profileName = profileError = profileStatus = '';
    namingProfile = true;
    await tick();
    profileNameInput?.focus();
  }

  function closeProfileForm() {
    namingProfile = false;
    profileButton?.focus();
  }

  function saveSelection(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !selected.length) return;
    profileError = '';
    try {
      const next = updateProfile(loadProfiles(project), '', {
        name: profileName, title, notes: selected, images: includeImages, sidebar, redirects,
      });
      saveProfiles(project, next);
      profiles = next;
      profileStatus = t('Profile “{name}” saved.', { name: profileName.trim() });
      closeProfileForm();
    } catch (failure) {
      profileError = message(failure);
    }
  }

  onMount(() => { if (initialNote) void firstIndex.then(() => prepare()); });

  async function prepare(event?: SubmitEvent) {
    event?.preventDefault();
    if (busy || !selected.length || signal.aborted) return;
    busy = 'prepare';
    error = '';
    output = '';
    const options = { title: title.trim() || host.projectName, paths: selected, includeImages, includeBacklinks,
       includeReviewBanners, automaticGlossaryLinks, sidebar, redirects, expandSubmenus, defaultLanguage, showLanguageSwitcher };
    try {
      await host.flush();
      signal.throwIfAborted();
      review = await buildSite({
        ...options,
        host,
        signal,
        readNote: (path) => readPublishNote(api, path, signal),
      });
      reviewedOptions = options;
    } catch (failure) {
      if (!signal.aborted) error = message(failure);
    } finally {
      busy = undefined;
    }
  }

  async function openPreview() {
    if (!preview || !review || busy || signal.aborted) return;
    busy = 'preview';
    error = '';
    try {
      await preview.start(reviewedOptions);
      if (!signal.aborted) close();
    } catch (failure) {
      if (!signal.aborted) error = message(failure);
    } finally {
      busy = undefined;
    }
  }

  async function write() {
    if (!review || busy || output || signal.aborted) return;
    busy = 'write';
    error = '';
    try {
      output = await saveSite(review, api, signal) ?? '';
    } catch (failure) {
      if (!signal.aborted) error = message(failure);
    } finally {
      busy = undefined;
    }
  }

  async function startLive() {
    if (!live || !review || busy || signal.aborted) return;
    busy = 'live';
    error = '';
    try {
      livePath = await live.start({ ...reviewedOptions, paths: review.notes }) ?? livePath;
    } catch (failure) {
      if (!signal.aborted) error = message(failure);
    } finally {
      busy = undefined;
    }
  }
</script>

{#if review}
  {#if livePath}<p class="export-path" role="status"><code>{livePath}</code></p>{/if}
  <div class="modal-form" aria-busy={!!busy}>
    {#if output}
      <p role="status"><strong>{t('Website exported.')}</strong> {mobileApp ? t('Unzip it, then open the homepage or upload the whole site to your static host.') : t('Open index.html or upload the whole folder to your static host.')}</p>
      <p class="export-path"><code>{output}</code></p>
    {:else}
      <p>{t('Ready to export {notes} and {images}.', {
        notes: review.notes.length === 1 ? t('1 note') : t('{count} notes', { count: review.notes.length }),
        images: review.images.size === 1 ? t('1 image') : t('{count} images', { count: review.images.size }),
      })}</p>
      <details>
        <summary>{t('Notes included in the export')}</summary>
        <ul>{#each review.notes as path}<li>{path}</li>{/each}</ul>
      </details>
      {#if review.excluded.length}
        <details>
          <summary>{review.excluded.length} {review.excluded.length === 1 ? t('note marked') : t('notes marked')} <code>publish: false</code></summary>
          <ul>{#each review.excluded as path}<li>{path}</li>{/each}</ul>
        </details>
      {/if}
      {#if review.warnings.length}
        <details open>
          <summary>{t('Skipped sidebar links or old URLs')}</summary>
          <ul>{#each review.warnings as warning}<li>{warning}</li>{/each}</ul>
        </details>
      {/if}
      {#if review.images.size}
        <details>
          <summary>{t('Images included in the export')}</summary>
          <ul>{#each review.images.keys() as path}<li>{path}</li>{/each}</ul>
        </details>
      {/if}
      <p class="muted">{mobileApp ? t('The website will be saved as a ZIP.') : t('Choose where to create the site folder.')}</p>
    {/if}
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
    <div class="publish-actions">
      <button type="button" class="secondary" disabled={!!busy} onclick={() => { review = undefined; error = ''; }}>{output ? t('Change selection') : t('Back to selection')}</button>
      {#if preview}<button type="button" class="secondary" disabled={!!busy} onclick={openPreview}>{busy === 'preview' ? t('Opening…') : t('Open live preview in browser')}</button>{/if}
      {#if live}<button type="button" class="secondary" disabled={!!busy} onclick={startLive}>{busy === 'live' ? t('Preparing…') : t('Start live publishing')}</button>{/if}
      {#if !output}<button type="button" class="primary" disabled={!!busy} onclick={write}>{busy === 'write' ? t('Exporting…') : mobileApp ? t('Export website ZIP') : t('Export website')}</button>{/if}
    </div>
  </div>
{:else}
  <div class="modal-form" aria-busy={!!busy}>
    <form class="publish-fields" onsubmit={prepare}>
      {#if profiles.length}
        <label>{t('Export profile')} <select value="" disabled={!!busy} onchange={(event) => {
          const profile = profiles.find(({ name }) => name === event.currentTarget.value);
          if (profile) applyProfile(profile);
          event.currentTarget.value = '';
        }}>
          <option value="" disabled>{t('Choose export profile')}</option>
          {#each profiles as profile (profile.name)}<option value={profile.name}>{profile.name}</option>{/each}
        </select></label>
      {/if}
      <label for="publish-title">{t('Website title')}</label>
      <input id="publish-title" type="text" placeholder={host.projectName} bind:value={title} maxlength="160" disabled={!!busy} />
      <label for="publish-filter">{t('Find notes to include')}</label>
      <input id="publish-filter" type="search" bind:value={query} disabled={!!busy} />
      <fieldset class="publish-selection" disabled={!!busy}>
        <legend>{t('Notes to publish')}</legend>
        <div class="publish-actions">
          <button type="button" class="secondary" disabled={!visible.length} onclick={() => select(visible.map(({ path }) => path), true)}>{t('Select shown')}</button>
          <button type="button" class="secondary" disabled={!selected.length} onclick={() => { selection = new Set(); }}>{t('Clear selection')}</button>
          <span role="status">{selected.length} {t('selected')}</span>
        </div>
        {#if visible.length}
          <ul class="publish-list">
            {#each visible as { path } (path)}
              <li><label><input type="checkbox" checked={selection.has(path)} onchange={(event) => select([path], event.currentTarget.checked)} /> <span>{path}</span></label></li>
            {/each}
          </ul>
        {:else}
          <p class="muted">{t('No notes match.')}</p>
        {/if}
      </fieldset>
      <label class="publish-option"><input type="checkbox" bind:checked={includeImages} disabled={!!busy} /> {t('Include referenced local images')}</label>
      <p class="muted">{t('The export skips notes marked')} <code>publish: false</code>.</p>
      {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
      <div class="publish-actions">
        <button class="primary" type="submit" disabled={!!busy || !selected.length}>{busy ? t('Preparing…') : t('Review export')}</button>
        <button class="secondary" type="button" bind:this={profileButton} aria-expanded={namingProfile}
          disabled={!!busy || !selected.length} onclick={() => namingProfile ? closeProfileForm() : openProfileForm()}>{t('Save selection as profile')}</button>
      </div>
    </form>
    {#if namingProfile}
      <form class="publish-fields" onsubmit={saveSelection}>
        <label for="publish-profile-name">{t('Profile name')}</label>
        <input id="publish-profile-name" type="text" bind:this={profileNameInput} bind:value={profileName} maxlength="80" required disabled={!!busy} />
        {#if profileError}<p class="modal-error" role="alert">{profileError}</p>{/if}
        <div class="publish-actions">
          <button class="primary" type="submit" disabled={!!busy || !selected.length}>{t('Save profile')}</button>
          <button class="secondary" type="button" disabled={!!busy} onclick={closeProfileForm}>{t('Cancel')}</button>
        </div>
      </form>
    {/if}
    {#if profileStatus}<p role="status">{profileStatus}</p>{/if}
  </div>
{/if}

<style>
  .publish-fields { display: grid; gap: inherit; }
  .publish-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .publish-actions span { color: var(--muted); font-size: .85rem; }
  .publish-selection { border: 1px solid var(--line); border-radius: 6px; min-width: 0; margin: 0; }
  .publish-list { max-height: 32vh; overflow: auto; padding: 0; list-style: none; margin: 8px 0 0; }
  .publish-list label, .publish-option { display: flex; align-items: baseline; gap: 8px; padding-block: 3px; }
  .publish-list span, .export-path { min-width: 0; overflow-wrap: anywhere; }
</style>
