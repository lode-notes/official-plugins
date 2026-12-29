const ImageSearch = (() => {
  function mount(root, signal, api) {
    const { document, project, projectFiles: files, imageSearch: { recognize, t } } = api;
    const cache = ImageSearchCache;
    const { maxBytes, options, includes, prompt, regions, matches, imageInput } = ImageRecognition;
    const element = (parent, tag, text) => {
      const node = parent.appendChild(document.createElement(tag));
      if (text) node.textContent = text;
      return node;
    };
    const button = (parent, text) => {
      const node = element(parent, 'button', text);
      node.type = 'button';
      return node;
    };

    const panel = element(root, 'section');
    panel.className = 'lode-image-search';
    element(panel, 'h2', t('Search images'));
    element(panel, 'p', t('Search for visible objects, such as “red bike,” or words written by hand.'));
    const label = element(panel, 'label', t('Search indexed images'));
    const input = element(label, 'input');
    input.type = 'search';
    input.maxLength = 200;
    const toolbar = element(panel, 'div');
    const update = button(toolbar, t('Update index'));
    const pause = button(toolbar, t('Stop indexing'));
    const clear = button(toolbar, t('Clear index'));
    const progress = element(panel, 'p');
    progress.setAttribute('role', 'status');
    const summary = element(panel, 'p');
    summary.setAttribute('aria-live', 'polite');
    const list = element(panel, 'ul');
    const preview = element(panel, 'div');
    let rows = new Map();
    let job, previewJob, url;

    function controls() {
      update.disabled = clear.disabled = Boolean(job);
      pause.disabled = !job || job.signal.aborted;
    }

    function resetPreview() {
      previewJob?.abort();
      if (url) URL.revokeObjectURL(url);
      url = undefined;
      preview.replaceChildren();
    }

    async function show({ row, region }) {
      resetPreview();
      previewJob = new AbortController();
      const live = AbortSignal.any([signal, previewJob.signal]);
      const heading = element(preview, 'h3', row.path);
      heading.tabIndex = -1;
      heading.focus();
      const status = element(preview, 'p', region.text);
      try {
        const file = await files.stat(row.path);
        if (file.stamp !== row.stamp) throw new Error('changed');
        const bytes = await files.read(file, maxBytes, live);
        live.throwIfAborted();
        url = URL.createObjectURL(new Blob([bytes]));
        const stage = element(preview, 'div');
        stage.className = 'lode-image-search-preview';
        const image = element(stage, 'img');
        image.alt = row.path;
        image.src = url;
        if (region.box) {
          const [left, top, right, bottom] = region.box;
          const mark = element(stage, 'span');
          mark.setAttribute('aria-hidden', 'true');
          mark.style.inset = `${top / 10}% ${(1000 - right) / 10}% ${(1000 - bottom) / 10}% ${left / 10}%`;
        } else {
          element(preview, 'p', t('No reliable highlight is available for this match.'));
        }
        button(preview, t('Open original image')).onclick = () => {
          void api.workspace.openFile(row.path).catch(() => { status.textContent = t('Could not open this image.'); });
        };
      } catch {
        if (!live.aborted) status.textContent = t('The image is unavailable or changed. Update the index and try again.');
      }
    }

    function render() {
      if (signal.aborted) return;
      const mode = options(api.settings);
      const paths = new Set(files.attachmentPaths());
      const indexed = [...rows.values()].filter((row) => row.key === mode.key && paths.has(row.path) && includes(row.path, mode));
      const query = input.value.trim();
      const hits = matches(indexed, query);
      list.replaceChildren();
      summary.textContent = query
        ? t('Matches: {count} · Indexed images: {indexed}', { count: hits.length, indexed: indexed.length })
        : t('Indexed images: {count}', { count: indexed.length });
      for (const hit of hits.slice(0, 100)) {
        const item = element(list, 'li');
        button(item, hit.row.path).onclick = () => { void show(hit); };
        const kind = hit.region.kind === 'photo' ? t('Photo') : t('Handwriting');
        element(item, 'span', `${kind}: ${hit.region.text}`);
      }
      if (hits.length > 100) element(list, 'li', t('Showing the first 100 matches. Refine your search to see others.'));
    }

    async function run(action) {
      if (job || signal.aborted) return;
      job = new AbortController();
      const live = AbortSignal.any([signal, job.signal]);
      controls();
      try {
        await navigator.locks.request(`lode-images-search:${project}`, { signal: live }, async () => {
          live.throwIfAborted();
          rows = new Map((await cache.list(project)).map((row) => [row.path, row]));
          live.throwIfAborted();
          if (action === 'clear') {
            await cache.remove(project, rows.keys());
            rows.clear();
            resetPreview();
            progress.textContent = t('Image search index cleared.');
            render();
            return;
          }
          render();
          const mode = options(api.settings);
          if (action === 'load' && !mode.automatic) return;
          if (!mode.photos && !mode.handwriting) {
            progress.textContent = t('Enable photo search or handwriting recognition in Lode Images settings.');
            return;
          }
          const paths = files.attachmentPaths().filter((path) => includes(path, mode));
          const keep = new Set(paths);
          const removed = [...rows.keys()].filter((path) => !keep.has(path));
          if (removed.length) await cache.remove(project, removed);
          for (const path of removed) rows.delete(path);
          let completed = 0;
          let skipped = 0;
          for (const path of paths) {
            live.throwIfAborted();
            progress.textContent = t('Checking image {current} of {total}…', { current: ++completed, total: paths.length });
            try {
              const file = await files.stat(path);
              const previous = rows.get(path);
              if (previous?.stamp === file.stamp && previous.key === mode.key) continue;
              if (previous) {
                rows.delete(path);
                await cache.remove(project, [path]);
              }
              if (file.size > maxBytes) {
                skipped++;
                continue;
              }
              const bytes = await files.read(file, maxBytes, live);
              const image = await imageInput(bytes, live);
              const found = [];
              if (mode.photos) found.push(...regions(await recognize(image, prompt('photo'), live), 'photo'));
              if (mode.handwriting) {
                found.push(...regions(await recognize(image, prompt('handwriting', mode.language), live), 'handwriting'));
              }
              const row = { project, path, stamp: file.stamp, key: mode.key, regions: found };
              live.throwIfAborted();
              if ((await files.stat(path)).stamp !== file.stamp) throw new Error('changed');
              live.throwIfAborted();
              await cache.put(row);
              rows.set(path, row);
            } catch (error) {
              live.throwIfAborted();
              if (['server-unavailable', 'server-rejected', 'timed-out'].includes(error)) throw error;
              skipped++;
            }
          }
          progress.textContent = skipped
            ? t('Index updated. Images skipped: {count}.', { count: skipped })
            : t('Image index is up to date.');
        });
      } catch (error) {
        if (!signal.aborted) {
          if (live.aborted) progress.textContent = t('Image indexing stopped.');
          else if (error === 'server-unavailable' || error === 'server-rejected') {
            progress.textContent = t('Start the local image model server on port 8080 with the lode-images alias, then update the index.');
          } else if (error === 'timed-out') progress.textContent = t('The local image model took too long to respond.');
          else progress.textContent = t('Could not update the local image index.');
        }
      } finally {
        job = undefined;
        if (!signal.aborted) {
          controls();
          render();
        }
      }
    }

    input.oninput = () => { resetPreview(); render(); };
    update.onclick = () => { void run('update'); };
    pause.onclick = () => {
      job?.abort();
      progress.textContent = t('Stopping after the current image…');
      controls();
    };
    clear.onclick = () => { void run('clear'); };
    const unsubscribe = api.onSettingsChange?.(() => {
      job?.abort();
      resetPreview();
      render();
    });
    const timer = setInterval(() => {
      if (options(api.settings).automatic) void run('update');
    }, 60_000);
    void run('load');
    return () => {
      clearInterval(timer);
      unsubscribe?.();
      job?.abort();
      resetPreview();
      panel.remove();
    };
  }

  function activate(api) {
    if (api.platform !== 'desktop' || !api.imageSearch || !api.projectFiles?.attachmentPaths || !navigator.locks) return;
    const { t } = api.imageSearch;
    api.addStyle(`
      .lode-image-search { padding: 1rem; overflow-wrap: anywhere; }
      .lode-image-search label input, .lode-image-search li span { display: block; }
      .lode-image-search button { margin: .25em .5em .25em 0; }
      .lode-image-search-preview { position: relative; width: fit-content; max-width: 100%; }
      .lode-image-search-preview img { display: block; max-width: 100%; height: auto; }
      .lode-image-search-preview span { position: absolute; border: 2px solid #ffcf33; box-shadow: 0 0 0 1px #1e1b16; pointer-events: none; }
    `);
    const title = t('Search images');
    api.workspace.registerView('image-search', title, (root, { signal }) => mount(root, signal, api));
    api.commands.register('image-search', {
      title,
      async run({ pane }) { await api.workspace.openView('image-search', pane); },
    });
  }

  return { activate };
})();
