const ImageGrids = (() => {
  const opening = '::: lode-tools.image-grids/grid';
  const fencePattern = /^ {0,3}(:{3,12})[ \t]+lode-tools\.image-grids\/grid[ \t]*$/u;
  const gridSelector = '.lode-image-grid[data-grid-body]';
  const panesSelector = '[data-lode-part="note-pane"]';
  const imageSelector = 'div.inline-image[data-kind="image"]';

  function serializeGrid(document, { body, html, closed, argument }) {
    if (!closed || argument) return null;
    const template = document.createElement('template');
    template.innerHTML = html;
    const images = [...template.content.children];
    const lines = body.split('\n').filter((line) => line.trim());
    if (images.length < 2 || images.length !== lines.length ||
        [...template.content.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim()) ||
        !images.every((image) => image.matches(imageSelector))) return null;

    const grid = document.createElement('div');
    grid.className = 'lode-image-grid';
    // Keep edge whitespace through HTML sanitization so offsets match the editor.
    grid.dataset.gridBody = JSON.stringify(body);
    for (const image of images) {
      const tile = document.createElement('div');
      tile.className = 'lode-image-grid-tile';
      tile.append(image);
      grid.append(tile);
    }
    return grid.outerHTML;
  }

  function createGrid(context, panes, { pane, path }) {
    const editor = context.editor.capture?.(pane);
    const view = editorView(context, panes[pane]);
    if (!editor || !view || editor.path !== path || editor.ranges.length !== 1) return;
    const { anchor, head } = editor.ranges[0];
    if (anchor === head) return;
    const { doc } = view.state;
    const first = doc.lineAt(Math.min(anchor, head));
    const last = doc.lineAt(Math.max(anchor, head) - 1);
    if (editor.markdown !== doc.toString()) return;
    const tree = context.codeMirror.language.ensureSyntaxTree(view.state, last.to, 100);
    if (!tree) return;
    const images = [];
    for (let number = first.number; number <= last.number; number++) {
      const line = doc.line(number);
      if (!line.text.trim()) continue;
      const from = line.from + line.text.search(/\S/u);
      const to = line.from + line.text.trimEnd().length;
      let image = tree.resolveInner(from, 1);
      while (image.parent && image.name !== 'Image') image = image.parent;
      if (image.name !== 'Image' || image.from !== from || image.to !== to ||
          image.parent?.name !== 'Paragraph' || image.parent.parent?.name !== 'Document') return;
      images.push(line.text);
    }
    if (images.length < 2) return;
    const before = first.number > 1 && doc.line(first.number - 1).text.trim() ? '\n' : '';
    const after = last.number < doc.lines && doc.line(last.number + 1).text.trim() ? '\n' : '';
    editor.apply([{ from: first.from, to: last.to, insert: `${before}${opening}\n\n${images.join('\n\n')}\n\n:::${after}` }]);
  }

  function editorView(context, root) {
    const cm = root?.querySelector('[data-lode-part="editor-pane"] .cm-editor');
    return cm && context.codeMirror.view.EditorView.findFromDOM(cm);
  }

  function reorder(body, from, to) {
    const lines = body.split('\n');
    const images = lines.filter((line) => line.trim());
    if (from === to || to < 0 || to >= images.length) return body;
    images.splice(to, 0, images.splice(from, 1)[0]);
    let index = 0;
    return lines.map((line) => line.trim() ? images[index++] : line).join('\n');
  }

  function mountGrid(context, grid, root, view, pane, { path, signal }) {
    const body = JSON.parse(grid.dataset.gridBody);
    const tiles = [...grid.children];
    const options = { signal };
    let dragging;
    let target;
    const highlight = (tile) => {
      target?.classList.remove('lode-image-grid-drop');
      target = tile;
      target?.classList.add('lode-image-grid-drop');
    };

    function move(from, to) {
      if (signal.aborted || !grid.isConnected || view.state.readOnly) return;
      const insert = reorder(body, from, to);
      if (insert === body) return;
      const line = view.state.doc.lineAt(view.posAtDOM(root));
      const fence = fencePattern.exec(line.text)?.[1];
      const start = line.to + 1;
      const end = start + body.length;
      if (!fence) return;
      try {
        const editor = context.editor.capture(pane);
        if (!editor || editor.path !== path || editor.markdown.slice(start, end) !== body ||
            editor.markdown[end] !== '\n' || editor.markdown.slice(end + 1).split('\n', 1)[0].trim() !== fence) return;
        editor.apply([{ from: start, to: end, insert }]);
      } catch {
        // The editor grant may have been denied or revoked.
      }
    }

    const handles = tiles.map((tile, index) => {
      const image = tile.querySelector(imageSelector);
      const label = image.querySelector('img')?.alt || image.textContent || image.dataset.target;
      const handle = context.document.createElement('button');
      handle.type = 'button';
      handle.className = 'lode-image-grid-handle';
      handle.draggable = true;
      handle.textContent = '⠿';
      handle.title = t('Drag to reorder. Use Left or Right to move one place.');
      handle.setAttribute('aria-label', t('Reorder image {number}: {label}', { number: index + 1, label }));
      handle.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        event.stopPropagation();
        move(index, index + (event.key === 'ArrowLeft' ? -1 : 1));
      }, options);
      handle.addEventListener('dragstart', (event) => {
        event.stopPropagation();
        dragging = index;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-lode-image-grid', '');
      }, options);
      tile.addEventListener('dragover', (event) => {
        if (dragging === undefined) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        highlight(tile);
      }, options);
      tile.addEventListener('drop', (event) => {
        if (dragging === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        const from = dragging;
        dragging = undefined;
        highlight();
        move(from, index);
      }, options);
      tile.prepend(handle);
      return handle;
    });
    grid.addEventListener('dragleave', (event) => {
      if (!grid.contains(event.relatedTarget)) highlight();
    }, options);
    grid.addEventListener('dragend', () => { dragging = undefined; highlight(); }, options);
    return () => { highlight(); handles.forEach((handle) => handle.remove()); };
  }

  return { activate(context) {
    const panes = () => [...context.document.querySelectorAll(panesSelector)];
    context.addStyle(`
      .lode-image-grid {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
        gap: .75rem; margin-block: 1em; align-items: start;
      }
      .lode-image-grid-tile { position: relative; min-width: 0; overflow-wrap: anywhere; }
      .markdown-body .lode-image-grid-tile > .inline-image > img { margin-block: 0; }
      .lode-image-grid-drop { outline: 2px solid var(--accent, currentColor); }
      .lode-image-grid-handle {
        position: absolute; inset-block-start: .25rem; inset-inline-end: .25rem; z-index: 1;
        cursor: grab; border: 1px solid var(--border); border-radius: .25rem;
        padding: .15rem .4rem; background: var(--surface, Canvas); color: var(--text, CanvasText);
      }
    `);
    context.markdown.registerSerializer('grid', (block) => serializeGrid(context.document, block));
    if (!context.editor.capture) return;
    context.commands.register('create', {
      title: t('Create image grid'),
      available: ({ kind, view, selection }) => kind === 'note' && view !== 'read' &&
        selection.split('\n').filter((line) => /^ {0,3}!\[/u.test(line)).length >= 2 ? true : null,
      run: (action) => createGrid(context, panes(), action),
    });
    context.markdown.registerRenderHook('live-preview', (root, location) => {
      if (location.scope !== 'widget') return;
      const grid = root.querySelector(`:scope > ${gridSelector}`);
      const paneElement = root.closest(panesSelector);
      const view = grid && editorView(context, paneElement);
      if (!view || view.state.readOnly || !paneElement) return;
      return mountGrid(context, grid, root, view, panes().indexOf(paneElement), location);
    });
  } };
})();
