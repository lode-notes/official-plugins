<script lang="ts">
  import { onDestroy, setContext, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { Writable } from 'svelte/store';
  import { Background, ConnectionMode, Controls, SelectionMode, SvelteFlow, type Connection as FlowLink, type NodeChangeset, type ResizeParams } from '@xyflow/svelte';
  import '@xyflow/svelte/style.css';
  import CanvasCard from './CanvasCard.svelte';
  import { openCanvasPng } from './CanvasPng.svelte';
  import CanvasTarget from './CanvasTarget.svelte';
  import { canvasFlow, flowId, type FlowCard, type FlowConnection } from './canvas-flow';
  import { canvasLimit, cardGeometry, cardLimit, colorPresets, connectionLimit, field, openCanvasDraft, saveCanvasDraft, side, writeCanvasDocument,
    type CanvasDraft, type CanvasScene, type Card, type CardKind } from './canvas-document';
  import { arrangeCards, canvasGrid, connectedSelection, copyScene, frameCards, type Arrangement } from './canvas-arrange';
  import { draftImageBoard } from './canvas-png';
  import type { CanvasMountContext, ProjectFiles, VisualWorkspaceHost } from './host';

  let { host, context, files, drafts, clipboard, onpreview }: {
    host: VisualWorkspaceHost; context: CanvasMountContext; files: ProjectFiles;
    drafts: Map<string, CanvasDraft>; clipboard: Writable<CanvasScene | undefined>; onpreview: () => void;
  } = $props();

  const t = (message: string, values?: Record<string, string>) =>
    host.t?.(message, values) ?? message.replace(/\{(\w+)\}/g, (match, key) => values?.[key] ?? match);
  const arrangements: { action: Arrangement; label: string }[] = [
    { action: 'left', label: t('Align left') }, { action: 'center', label: t('Align horizontal centers') },
    { action: 'right', label: t('Align right') }, { action: 'top', label: t('Align top') },
    { action: 'middle', label: t('Align vertical centers') }, { action: 'bottom', label: t('Align bottom') },
    { action: 'space-x', label: t('Space evenly horizontally') }, { action: 'space-y', label: t('Space evenly vertically') },
    { action: 'row', label: t('Arrange in a row') }, { action: 'grid', label: t('Arrange in a grid') },
  ];
  const snapGrid: [number, number] = [canvasGrid, canvasGrid];
  const path = untrack(() => context.path);
  const nodeTypes = { 'canvas-card': CanvasCard };
  const fileListId = `canvas-files-${crypto.randomUUID()}`;
  const life = new AbortController();
  let draft: CanvasDraft | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nodes = $state.raw<FlowCard[]>([]);
  let edges = $state.raw<FlowConnection[]>([]);
  let viewport = $state({ x: 0, y: 0, zoom: 1 });
  let board = $state<HTMLDivElement>();
  let projectPaths = $state.raw<readonly string[]>([]);
  const paths = $derived(new Set(projectPaths));
  const imagePaths = $derived(projectPaths.filter((path) => host.safeRelative(path) && host.imageType(path)));
  const pickedNodes = $derived(nodes.filter((node) => node.selected));
  const pickedEdges = $derived(edges.filter((edge) => edge.selected));
  const pickedCard = $derived(pickedNodes.length === 1 && !pickedEdges.length ? pickedNodes[0].data.card : undefined);
  const pickedEdge = $derived(pickedEdges.length === 1 && !pickedNodes.length ? pickedEdges[0].data?.connection : undefined);
  let previous = $state.raw<CanvasScene[]>([]);
  let next = $state.raw<CanvasScene[]>([]);
  let loading = $state(true);
  let ready = $state(false);
  let selecting = $state(false);
  let snapping = $state(false);
  let arrangement = $state<Arrangement>('left');
  const pickedCards = $derived(pickedNodes.map(({ data }) => data.card));
  const pickedScene = $derived(draft && pickedCards.length ? connectedSelection(draft.scene, pickedCards) : undefined);
  const frame = $derived(frameCards(pickedCards));
  let loadError = $state('');
  let saveError = $state('');
  let status = $state<'Saved' | 'Saving…' | 'Unsaved changes'>('Saved');
  let copying = $state(false);
  let converting = $state(false);
  let conversionError = $state('');
  let exportError = $state('');
  const noteEditors = new SvelteSet<string>();

  function hasRoom(cards: number, connections = 0) {
    if (!draft) return false;
    const { document } = draft;
    return document.cards.length - document.originals.cards.length + nodes.length + cards <= cardLimit &&
      document.connections.length - document.originals.connections.length + edges.length + connections <= connectionLimit;
  }

  setContext('lode-canvas-editor', { host: untrack(() => host), context: untrack(() => context),
    hasFile: (file: string) => paths.has(file), resize,
    editNote(id: string, editing: boolean) { if (editing) noteEditors.add(id); else noteEditors.delete(id); } });
  onDestroy(untrack(() => host.watchCanvas(({ files }) => { projectPaths = files; })));
  onDestroy(() => {
    life.abort();
    clearTimeout(timer);
    if (draft && draft.scene !== draft.saved && !saveError) void persist();
  });

  $effect(() => {
    const listener = () => life.abort();
    context.signal.addEventListener('abort', listener, { once: true });
    void load();
    return () => context.signal.removeEventListener('abort', listener);
  });

  const message = (error: unknown) => error instanceof Error ? error.message : String(error);

  async function load() {
    try {
      const cached = drafts.get(path);
      if (cached?.pending) await cached.pending.catch(() => {});
      life.signal.throwIfAborted();
      draft = cached && cached.scene !== cached.saved ? cached : await openCanvasDraft(files, path, life.signal);
      life.signal.throwIfAborted();
      draw();
      status = draft.scene === draft.saved ? 'Saved' : 'Unsaved changes';
      ready = true;
    } catch (error) {
      if (!life.signal.aborted) loadError = message(error);
    } finally { loading = false; }
  }

  function selection() {
    return new Set([...pickedNodes.map(({ data }) => `n:${data.card.id}`),
      ...pickedEdges.map(({ data }) => `e:${data?.connection.id}`)]);
  }

  function draw(selected = selection()) {
    if (!draft) return;
    ({ nodes, edges } = canvasFlow(draft.scene, selected));
  }

  async function persist() {
    clearTimeout(timer);
    if (!draft || draft.scene === draft.saved && !draft.pending) return;
    const current = draft;
    status = t('Saving…');
    saveError = '';
    try {
      await saveCanvasDraft(files, current);
      if (drafts.get(path) === current && current.scene === current.saved) drafts.delete(path);
      status = current.scene === current.saved ? 'Saved' : 'Unsaved changes';
    } catch (error) {
      saveError = message(error);
      status = 'Unsaved changes';
    }
  }

  function change(scene: CanvasScene, selected?: Set<string>) {
    if (!draft) return;
    draft.scene = scene;
    drafts.set(path, draft);
    draw(selected);
    status = 'Unsaved changes';
    clearTimeout(timer);
    if (!saveError) timer = setTimeout(() => { void persist(); }, 250);
  }

  function commit(scene: CanvasScene, selected?: Set<string>) {
    if (!draft) return;
    previous = [...previous.slice(-39), draft.scene];
    next = [];
    change(scene, selected);
  }

  function history(redo = false) {
    if (!draft) return;
    const target = (redo ? next : previous).at(-1);
    if (!target) return;
    if (redo) { previous = [...previous, draft.scene]; next = next.slice(0, -1); }
    else { next = [...next, draft.scene]; previous = previous.slice(0, -1); }
    change(target);
  }

  function addCard(type: CardKind) {
    if (!draft || !board || !hasRoom(1)) return;
    const { cards, connections } = draft.scene;
    const { width, height } = board.getBoundingClientRect();
    const id = crypto.randomUUID();
    const size = type === 'group' ? { width: 420, height: 260 } : { width: 250, height: 155 };
    // Place cards around the viewport center. A small offset keeps consecutive cards reachable.
    const offset = cards.length % 6 * 24;
    const x = (width / 2 - viewport.x) / viewport.zoom - size.width / 2 + offset;
    const y = (height / 2 - viewport.y) / viewport.zoom - size.height / 2 + offset;
    const fields = type === 'text' ? { text: '' } : type === 'file' ? { file: '' } :
      type === 'link' ? { url: '' } : { label: 'Group' };
    commit({ cards: [...cards, cardGeometry({ id, type, x: 0, y: 0, ...size, ...fields }, x, y)], connections }, new Set([`n:${id}`]));
  }

  function connect({ source, target, sourceHandle, targetHandle }: FlowLink): false {
    if (!draft || !hasRoom(0, 1)) return false;
    const { cards, connections } = draft.scene;
    const fromNode = cards.find(({ id }) => flowId(id) === source)?.id;
    const toNode = cards.find(({ id }) => flowId(id) === target)?.id;
    const fromSide = side(sourceHandle);
    const toSide = side(targetHandle);
    if (!fromNode || !toNode || fromNode === toNode || connections.some((edge) => edge.fromNode === fromNode && edge.toNode === toNode &&
      edge.fromSide === fromSide && edge.toSide === toSide)) return false;
    const id = crypto.randomUUID();
    commit({ cards, connections: [...connections, { id, fromNode, toNode, fromSide, toSide, toEnd: 'arrow' }] }, new Set([`e:${id}`]));
    return false;
  }

  function insertSelection(source: CanvasScene | undefined, paste = false) {
    if (!draft || !board || !source?.cards.length || !hasRoom(source.cards.length, source.connections.length)) return;
    const { width, height } = board.getBoundingClientRect();
    const offset = nodes.length % 6 * canvasGrid;
    const copies = copyScene(source, paste ? {
      x: (width / 2 - viewport.x) / viewport.zoom + offset,
      y: (height / 2 - viewport.y) / viewport.zoom + offset,
    } : undefined);
    const scene = draft.scene;
    commit({ cards: [...scene.cards, ...copies.cards], connections: [...scene.connections, ...copies.connections] },
      new Set(copies.cards.map(({ id }) => `n:${id}`)));
  }

  function arrangeSelection() {
    if (!draft) return;
    const scene = draft.scene;
    const arranged = new Map(arrangeCards(pickedCards, arrangement).map((card) => [card.id, card]));
    const cards = scene.cards.map((card) => arranged.get(card.id) ?? card);
    if (cards.some((card, index) => card !== scene.cards[index])) commit({ ...scene, cards });
  }

  function groupSelection() {
    if (!draft || !frame || !hasRoom(1)) return;
    const group = { ...frame, id: crypto.randomUUID(), type: 'group' as const, label: t('Group') };
    const scene = draft.scene;
    commit({ ...scene, cards: [...scene.cards, group] }, new Set([`n:${group.id}`]));
  }

  function removeSelection() {
    if (!draft || (!pickedNodes.length && !pickedEdges.length)) return;
    const removed = new Set(pickedNodes.map(({ data }) => data.card.id));
    const connections = new Set(pickedEdges.map(({ id }) => id));
    const scene = draft.scene;
    commit({ cards: scene.cards.filter(({ id }) => !removed.has(id)), connections: scene.connections.filter((edge) =>
      !connections.has(flowId(edge.id)) && !removed.has(edge.fromNode) && !removed.has(edge.toNode)) }, new Set());
  }

  function move(changes: NodeChangeset<FlowCard>) {
    const positions = new Map(changes.getByType('position').filter(({ dragging, position }) => dragging === false && position)
      .map(({ id, position }) => [id, position!]));
    if (!positions.size) return;
    queueMicrotask(() => {
      if (!draft || life.signal.aborted) return;
      const cards = draft.scene.cards.map((card) => {
        const position = positions.get(flowId(card.id));
        return position ? cardGeometry(card, position.x, position.y) : card;
      });
      if (cards.some((card, index) => card !== draft?.scene.cards[index])) commit({ ...draft.scene, cards });
    });
  }

  function resize(id: string, { x, y, width, height }: ResizeParams) {
    queueMicrotask(() => {
      if (!draft || life.signal.aborted) return;
      const scene = draft.scene;
      const cards = scene.cards.map((card) => card.id === id ? cardGeometry(card, x, y, width, height) : card);
      if (cards.some((card, index) => card !== scene.cards[index])) commit({ ...scene, cards });
    });
  }

  function editCard(id: string, key: string, value: string | undefined) {
    if (!draft) return;
    const scene = draft.scene;
    const original = scene.cards.find((card) => card.id === id);
    if (!original || original[key] === value) return;
    const card = { ...original, [key]: value };
    if (key === 'file') delete card.subpath;
    commit({ ...scene, cards: scene.cards.map((entry) => entry === original ? card : entry) });
  }

  function editEdge(id: string, key: string, value: string | undefined) {
    if (!draft) return;
    const scene = draft.scene;
    const original = scene.connections.find((edge) => edge.id === id);
    if (!original || original[key] === value) return;
    commit({ ...scene, connections: scene.connections.map((edge) => edge === original ? { ...edge, [key]: value } : edge) });
  }

  async function convertToNote(event: SubmitEvent, card: Card) {
    event.preventDefault();
    const text = field(card.text);
    if (!draft || converting || !text.trim()) return;
    const name = field(new FormData(event.currentTarget as HTMLFormElement).get('noteName')).trim().replace(/\.md$/iu, '');
    if (!name.replace(/[.\s]/gu, '') || /[\\/]/u.test(name)) {
      conversionError = t('Enter a note filename.');
      return;
    }
    converting = true;
    conversionError = '';
    try {
      const file = await files.importFile(host.parentPath(path), new File([text], `${name}.md`, { type: 'text/markdown' }));
      if (life.signal.aborted) return;
      const scene = draft.scene;
      const current = scene.cards.find(({ id }) => id === card.id);
      if (current?.type !== 'text' || current.text !== text) {
        conversionError = `${t('The card changed before it could be converted. The note was created at:')} ${file}`;
        return;
      }
      const replacement: Card = { ...current, type: 'file', file };
      delete replacement.text;
      delete replacement.subpath;
      commit({ ...scene, cards: scene.cards.map((entry) => entry === current ? replacement : entry) });
    } catch (error) { conversionError = message(error); }
    finally { converting = false; }
  }

  function keyboard(event: KeyboardEvent) {
    if (event.isComposing) return;
    const editing = event.target instanceof Element && Boolean(event.target.closest('input, textarea, select, [contenteditable="true"]'));
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && key === 's') {
      event.preventDefault(); event.stopPropagation();
      if (editing && event.target instanceof HTMLElement) event.target.blur();
      void persist();
    } else if (!editing && (event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
      event.preventDefault(); event.stopPropagation(); history(key === 'y' || event.shiftKey);
    } else if (!editing && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      if (key === 'c' && pickedScene && !window.getSelection()?.toString()) {
        event.preventDefault(); event.stopPropagation(); $clipboard = pickedScene;
      } else if (key === 'v' && $clipboard) {
        event.preventDefault(); event.stopPropagation(); insertSelection($clipboard, true);
      }
    } else if (!editing && !event.ctrlKey && !event.metaKey && !event.altKey && (key === 'delete' || key === 'backspace')) {
      event.preventDefault(); event.stopPropagation(); removeSelection();
    }
  }

  async function saveCopy() {
    if (!draft || copying) return;
    const original = draft;
    const scene = original.scene;
    copying = true;
    try {
      const name = host.fileName(path).replace(/\.canvas$/iu, ' copy.canvas');
      const file = new File([writeCanvasDocument(original.document, scene)], name, { type: 'application/json' });
      if (file.size > canvasLimit) throw new Error(t('A Canvas file can be up to 8 MiB.'));
      const copyPath = await files.importFile(host.parentPath(path), file);
      if (original.scene === scene && drafts.get(path) === original) drafts.delete(path);
      context.open(copyPath);
    } catch (error) { saveError = message(error); }
    finally { copying = false; }
  }

  async function exportPng() {
    if (!draft || !board) return;
    exportError = '';
    const { x, y, zoom: scale } = viewport;
    try {
      await openCanvasPng({ host, context, files, paths, surface: board, board: draftImageBoard(draft.scene),
        view: { x, y, scale, width: board.clientWidth, height: board.clientHeight } });
    } catch (error) { exportError = message(error); }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (shortcuts are scoped to the focused editor) -->
<div class="canvas-editor" role="region" aria-label={t('{name} editor', { name: host.fileName(path) })} onkeydown={keyboard}>
  <header class="toolbar">
    <strong>{host.fileName(path)}</strong>
    <button type="button" class="secondary" disabled={converting} onclick={onpreview}>{t('Preview')}</button>
    {#if ready}
      <button type="button" class="secondary" aria-label={t('Add text card')} disabled={!hasRoom(1)} onclick={() => addCard('text')}>{t('Text')}</button>
      <button type="button" class="secondary" aria-label={t('Add file card')} disabled={!hasRoom(1)} onclick={() => addCard('file')}>{t('File')}</button>
      <button type="button" class="secondary" aria-label={t('Add link card')} disabled={!hasRoom(1)} onclick={() => addCard('link')}>{t('Link')}</button>
      <button type="button" class="secondary" aria-label={t('Add group')} disabled={!hasRoom(1)} onclick={() => addCard('group')}>{t('Group')}</button>
      <button type="button" class="secondary" disabled={!previous.length} onclick={() => history()}>{t('Undo')}</button>
      <button type="button" class="secondary" disabled={!next.length} onclick={() => history(true)}>{t('Redo')}</button>
      <button type="button" class="secondary" disabled={!pickedNodes.length && !pickedEdges.length} onclick={removeSelection}>{t('Delete')}</button>
      <button type="button" class="secondary" disabled={status !== 'Unsaved changes'} onclick={persist}>{t('Save')}</button>
      <button type="button" class="secondary" disabled={!nodes.length} onclick={exportPng}>{t('Export PNG')}</button>
      <span role="status" class="save-status">{status}</span>
    {/if}
  </header>
  {#if loading}<p role="status">{t('Loading canvas…')}</p>{/if}
  {#if loadError}<p role="alert">{loadError}</p>{/if}
  {#if conversionError}<p role="alert">{conversionError}</p>{/if}
  {#if exportError}<p role="alert">{exportError}</p>{/if}
  {#if saveError}
    <div class="save-error" role="alert">
      <span>{t('Canvas changes could not be saved.')} {saveError}</span>
      <button type="button" class="secondary" disabled={copying} onclick={saveCopy}>{t('Save as a new canvas')}</button>
    </div>
  {/if}
  {#if ready}
    <div class="toolbar" role="group" aria-label={t('Canvas arrangement')}>
      <button type="button" class="secondary" aria-pressed={selecting} onclick={() => selecting = !selecting}>{t('Box select')}</button>
      <button type="button" class="secondary" aria-pressed={snapping} onclick={() => snapping = !snapping}>{t('Snap to grid')}</button>
      <select aria-label={t('Arrangement')} bind:value={arrangement} disabled={pickedCards.length < 2}>
        {#each arrangements as { action, label } (action)}
          <option value={action} disabled={action.startsWith('space-') && pickedCards.length < 3}>{label}</option>
        {/each}
      </select>
      <button type="button" class="secondary" disabled={pickedCards.length < (arrangement.startsWith('space-') ? 3 : 2)}
        onclick={arrangeSelection}>{t('Arrange')}</button>
      <button type="button" class="secondary" disabled={!frame || !hasRoom(1)} onclick={groupSelection}>{t('Group selection')}</button>
      <button type="button" class="secondary" disabled={!pickedScene}
        onclick={() => { $clipboard = pickedScene; }}>{t('Copy selected cards')}</button>
      <button type="button" class="secondary" disabled={!$clipboard || !hasRoom($clipboard.cards.length, $clipboard.connections.length)}
        onclick={() => insertSelection($clipboard, true)}>{t('Paste cards')}</button>
      <button type="button" class="secondary" disabled={!pickedScene || !hasRoom(pickedScene.cards.length, pickedScene.connections.length)}
        onclick={() => insertSelection(pickedScene)}>{t('Duplicate selected cards')}</button>
    </div>
    <div class="board" bind:this={board}>
      <SvelteFlow {nodeTypes} bind:nodes bind:edges bind:viewport fitView={nodes.length > 0} minZoom={.08} maxZoom={4}
        connectionMode={ConnectionMode.Loose} onbeforeconnect={connect} onnodeschange={move} deleteKey={null}
        zIndexMode="manual" elementsSelectable nodesConnectable nodesDraggable elevateNodesOnSelect={false}
        selectionMode={SelectionMode.Full} selectionOnDrag={selecting} panOnDrag={!selecting} snapGrid={snapping ? snapGrid : undefined}
        onlyRenderVisibleElements={!noteEditors.size}>
        <Background gap={canvasGrid} />
        <Controls showLock={false} />
      </SvelteFlow>
    </div>
    {#if pickedCard || pickedEdge}
      {@const color = field((pickedCard ?? pickedEdge)?.color)}
      <div class="inspector" role="group" aria-label={t('Canvas selection properties')}>
        {#if pickedCard}
          {@const card = pickedCard}
          {#key card.id}
            {#if card.type === 'text'}
              <label>{t('Card text')}<textarea rows="3" value={field(card.text)} onchange={(event) => editCard(card.id, 'text', event.currentTarget.value)}></textarea></label>
              {#if field(card.text).trim()}
                <form class="convert-note" onsubmit={(event) => convertToNote(event, card)}>
                  <label>{t('Note name')}<input type="text" name="noteName" required maxlength="100" disabled={converting} /></label>
                  <button type="submit" class="secondary" disabled={converting}>{t('Convert to note')}</button>
                </form>
              {/if}
            {:else if card.type === 'file'}
              <label>{t('Project file')}<input type="text" list={fileListId} value={field(card.file)}
                onchange={(event) => {
                  const input = event.currentTarget;
                  if (!input.value || paths.has(input.value)) editCard(card.id, 'file', input.value);
                  else { input.setCustomValidity('Choose a file from this project.'); input.reportValidity(); input.value = field(card.file); input.setCustomValidity(''); }
                }} /></label>
              <datalist id={fileListId}>{#each projectPaths as file (file)}<option value={file}></option>{/each}</datalist>
              {#if host.isMarkdown(field(card.file))}
                {#key card.file}
                  <CanvasTarget {host} path={field(card.file)} subpath={field(card.subpath)}
                    onchange={(value) => editCard(card.id, 'subpath', value || undefined)} />
                {/key}
              {/if}
            {:else}
              {@const key = card.type === 'link' ? 'url' : 'label'}
              <label>{card.type === 'link' ? 'Web address' : 'Group label'}<input type="text" value={field(card[key])}
                onchange={(event) => editCard(card.id, key, event.currentTarget.value)} /></label>
              {#if card.type === 'group'}
                <label>{t('Background image')}<input type="text" list={fileListId} value={field(card.background)}
                  onchange={(event) => {
                    const input = event.currentTarget;
                    if (!input.value || imagePaths.includes(input.value)) editCard(card.id, 'background', input.value || undefined);
                    else { input.setCustomValidity(t('Choose an image from this project.')); input.reportValidity(); input.value = field(card.background); input.setCustomValidity(''); }
                  }} /></label>
                <datalist id={fileListId}>{#each imagePaths as file (file)}<option value={file}></option>{/each}</datalist>
              {/if}
            {/if}
          {/key}
        {:else if pickedEdge}
          {@const edge = pickedEdge}
          <label>{t('Connection label')}<input type="text" value={field(edge.label)} onchange={(event) => editEdge(edge.id, 'label', event.currentTarget.value || undefined)} /></label>
          <label class="check"><input type="checkbox" checked={edge.fromEnd === 'arrow'} onchange={(event) => editEdge(edge.id, 'fromEnd', event.currentTarget.checked ? 'arrow' : 'none')} /> {t('Start arrow')}</label>
          <label class="check"><input type="checkbox" checked={edge.toEnd === 'arrow' || edge.toEnd === undefined} onchange={(event) => editEdge(edge.id, 'toEnd', event.currentTarget.checked ? 'arrow' : 'none')} /> {t('End arrow')}</label>
        {/if}
        <label>{t('Color')}<select value={color} onchange={(event) => {
          const value = event.currentTarget.value || undefined;
          if (pickedCard) editCard(pickedCard.id, 'color', value);
          else if (pickedEdge) editEdge(pickedEdge.id, 'color', value);
        }}>
          <option value="">{t('Default')}</option>
          {#each ['Red', 'Orange', 'Yellow', 'Green', 'Cyan', 'Purple'] as name, index (name)}
            <option value={String(index + 1)}>{name}</option>
          {/each}
          {#if color && !Object.hasOwn(colorPresets, color)}<option value={color}>{color}</option>{/if}
        </select></label>
      </div>
    {/if}
  {/if}
</div>

<style>
  .canvas-editor { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .toolbar, .inspector, .save-error { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; align-items: center; }
  .toolbar, .save-error { border-bottom: 1px solid var(--line); }
  .toolbar strong { margin-right: auto; overflow-wrap: anywhere; }
  .toolbar button { min-height: 30px; }
  .toolbar button[aria-pressed='true'] { outline: 2px solid var(--accent); outline-offset: -2px; }
  .save-status { color: var(--muted); font-size: .82rem; }
  .board { flex: 1; min-height: 130px; min-width: 0; background: var(--surface); overflow: hidden;
    --xy-edge-stroke: var(--muted); --xy-edge-stroke-selected: var(--accent); --xy-handle-background-color: var(--muted);
    --xy-resize-background-color: var(--accent); --xy-background-pattern-dots-color: var(--line);
    --xy-controls-button-background-color: var(--surface); --xy-controls-button-color: var(--text);
    --xy-controls-button-background-color-hover: var(--surface-hover); --xy-controls-button-border-color: var(--line); }
  .inspector { border-top: 1px solid var(--line); align-items: end; max-height: 38%; overflow: auto; }
  .inspector label { display: grid; gap: 3px; flex: 1 1 125px; min-width: 0; color: var(--muted); font-size: .83rem; }
  .inspector input, .inspector textarea, .inspector select { width: 100%; min-width: 0; }
  .inspector .check { display: flex; flex: 0 0 auto; align-items: center; padding: 7px 0; }
  .inspector .check input { width: auto; }
  .convert-note { display: flex; flex-wrap: wrap; gap: 6px; align-items: end; flex: 1 1 240px; }
  .save-error, p[role='alert'] { color: var(--danger, var(--text)); }
  p { margin: 8px; }
</style>
