<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { Readable } from 'svelte/store';
  import { defaultGraphDisplay, defaultGraphFilters } from './settings';
  import type { GraphDisplay, GraphFilters, OrphanFilter, SavedGraphView } from './settings';
  import type { GraphAppearance, GraphIndex, ProjectGraph, SearchMatches, VisualWorkspaceHost } from './host';
  import SpatialView from './SpatialView.svelte';
  import GraphColorGroups from './GraphColorGroups.svelte';
  import GraphDisplayControls from './GraphDisplayControls.svelte';
  import { exploreGraph, graphNodeColors, graphNodeKinds, graphPluginLayout } from './graph';
  import { forceGraphLayout, sizeGraphNodes } from './graph-forces';
  import { graphColors, readColorGroups, writeColorGroups } from './graph-groups';
  import type { ColorGroup } from './graph-groups';

  let { host, project, initialCenter, defaults = defaultGraphFilters, savedViews = [], initialView, following, onopen, ontag, onsessionmap }: {
    host: VisualWorkspaceHost; project: string; initialCenter?: string;
    defaults?: GraphFilters; savedViews?: SavedGraphView[]; initialView?: SavedGraphView;
    following?: Readable<{ path?: string } | undefined>;
    onopen: (path: string) => void; ontag: (tag: string) => void;
    onsessionmap?: () => void;
  } = $props();

  const t = $derived(host.t ?? ((message: string) => message));
  let index = $state.raw<GraphIndex>();
  let search = $state.raw<SearchMatches>();
  let appearance = $state.raw<GraphAppearance>({ colors: [], layouts: [], hardwareAcceleration: false });
  onDestroy(untrack(() => host.watchGraph((next) => { index = next; })));
  onDestroy(untrack(() => host.watchSearch((next) => { search = next; })));
  onDestroy(untrack(() => host.watchAppearance((next) => { appearance = next; })));
  let projectGraph = $state.raw<ProjectGraph>();
  let center = $state(untrack(() => initialCenter));
  $effect(() => {
    if ($following?.path) center = $following.path;
  });
  let hops = $state(untrack(() => defaults.hops));
  let tags = $state(untrack(() => defaults.tags));
  let attachments = $state(untrack(() => defaults.attachments));
  let unresolved = $state(untrack(() => defaults.unresolved ?? false));
  let display = $state<GraphDisplay | undefined>(untrack(() => defaults.display));
  let orphans = $state<OrphanFilter>(untrack(() => defaults.orphans));
  let filter = $state(untrack(() => defaults.query));
  let selectedView = $state.raw(untrack(() => initialView));
  let selected = $state<string>();
  let focusNode = $state.raw<{ id: string }>();
  let error = $state('');
  let building = $state(false);
  let refresh = $state(0);
  let groups = $state.raw(readColorGroups(untrack(() => project)));
  let colors = $state.raw<ReadonlyMap<string, string>>(new Map());
  let groupErrors = $state.raw<string[]>([]);
  let connectionLimit = $state(25);
  let layoutId = $state('');

  const showUnresolved = $derived(Boolean(host.supportsUnresolvedLinks && unresolved));
  const graph = $derived(projectGraph && graphNodeKinds(projectGraph, tags, attachments, showUnresolved));
  const local = $derived(center && graph?.nodes.has(center) ? center : undefined);
  const view = $derived(graph && exploreGraph(graph, { center: local, hops, filter, orphans }));
  const layouts = $derived([...appearance.layouts].sort((a, b) => a.id.localeCompare(b.id)));
  const layout = $derived(layouts.find(({ id }) => id === layoutId));
  const styles = $derived([...appearance.colors].sort((a, b) => a.id.localeCompare(b.id)));
  const appearanceOptions = $derived(display ?? defaultGraphDisplay);
  const nodeSize = $derived(appearanceOptions.nodeSize);
  const forceLayout = $derived(appearanceOptions.forceLayout);
  const centerStrength = $derived(appearanceOptions.centerStrength);
  const repelStrength = $derived(appearanceOptions.repelStrength);
  const linkStrength = $derived(appearanceOptions.linkStrength);
  const linkDistance = $derived(appearanceOptions.linkDistance);
  const nodes = $derived.by(() => {
    if (!view || !graph) return;
    const sized = sizeGraphNodes(view.nodes, nodeSize);
    if (layout) return graphPluginLayout(graph, sized, view.edges, layout, local);
    return forceLayout ? forceGraphLayout(sized, view.edges, { centerStrength, repelStrength, linkStrength, linkDistance }, local) : sized;
  });
  const nodeColors = $derived(view && graph ? graphNodeColors(graph, view.nodes, colors, styles, local) : colors);
  const unresolvedMarks = $derived(new Set(view?.nodes.filter(({ id }) => graph?.nodes.get(id)?.kind === 'unresolved').map(({ id }) => id)));
  const active = $derived(selected && view?.visible.has(selected) ? graph?.nodes.get(selected) : undefined);
  const presetDisplay = $derived(selectedView?.display ?? defaultGraphDisplay);
  const savedView = $derived(selectedView?.query === filter && selectedView.hops === hops &&
    selectedView.orphans === orphans && selectedView.tags === tags && selectedView.attachments === attachments &&
    (selectedView.unresolved ?? false) === unresolved &&
    (Object.keys(defaultGraphDisplay) as (keyof GraphDisplay)[]).every((key) => presetDisplay[key] === appearanceOptions[key])
    ? selectedView : undefined);
  const bookmarkLabel = $derived(savedView ? 'Bookmark saved graph view' : local ? 'Bookmark local graph' : 'Bookmark project graph');
  const related = $derived.by(() => {
    if (!graph || !active) return [];
    return [...graph.neighbors.get(active.id) ?? []].map((id) => graph.nodes.get(id)!)
      .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  });

  $effect(() => {
    const snapshot = index;
    void refresh;
    if (!snapshot || snapshot.indexing) return;
    const controller = new AbortController();
    const { signal } = controller;
    building = true;
    error = '';
    void snapshot.build(signal, host.supportsUnresolvedLinks).then((next) => {
      if (!signal.aborted) projectGraph = next;
    }).catch((failure) => {
      if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    }).finally(() => {
      if (!signal.aborted) building = false;
    });
    return () => controller.abort();
  });

  $effect(() => {
    const rules = groups;
    groupErrors = [];
    if (!rules.length) { colors = new Map(); return; }
    const find = search;
    if (!find) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      void graphColors(find, rules, signal).then((result) => {
        if (!signal.aborted) { colors = result.colors; groupErrors = result.errors; }
      }).catch((failure) => {
        if (!signal.aborted) groupErrors = [failure instanceof Error ? failure.message : String(failure)];
      });
    }, 100);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  function setGroups(next: ColorGroup[]) {
    writeColorGroups(project, next);
    groups = next;
  }

  function selectNode(id: string, focus = false) {
    selected = id;
    connectionLimit = 25;
    if (focus) focusNode = { id };
  }

  function activateNode(id: string, focus = false) {
    selectNode(id, focus);
    const node = graph?.nodes.get(id);
    if ($following && node?.kind === 'note') onopen(node.path);
  }

  function followNode(id: string) {
    if (!view?.visible.has(id)) {
      filter = '';
      orphans = 'all';
      if (!$following && local && !view?.distances?.has(id)) center = graph?.nodes.get(id)?.kind === 'unresolved' ? undefined : id;
    }
    activateNode(id, true);
  }

  function showNearby(id: string) {
    filter = '';
    orphans = 'all';
    center = id;
    selectNode(id);
  }

  function showVault() { center = undefined; }

  function applyView(filters: SavedGraphView) {
    selectedView = filters;
    hops = filters.hops;
    tags = filters.tags || !!local?.startsWith('tag:');
    attachments = filters.attachments || Boolean(local && graph?.nodes.get(local)?.kind === 'attachment');
    unresolved = filters.unresolved ?? false;
    display = filters.display;
    orphans = filters.orphans;
    filter = filters.query;
  }

  async function refreshProject() { await host.refresh(); refresh++; }
</script>

<div class="explorer" class:in-pane={following !== undefined}>
  <div class="toolbar">
    {#if onsessionmap}
      <button class="secondary" onclick={onsessionmap}>{t('Open session map')}</button>
    {/if}
    {#if savedViews.length}
      <label>{t('Saved graph view')} <select value="" onchange={(event) => {
        const view = savedViews.find(({ name }) => name === event.currentTarget.value);
        if (view) applyView(view);
        event.currentTarget.value = '';
      }}>
        <option value="" disabled>{t('Choose saved view')}</option>
        {#each savedViews as view (view.name)}<option value={view.name}>{view.name}</option>{/each}
      </select></label>
    {/if}
    <input type="search" placeholder={t('Filter by name or path')} aria-label={t('Filter graph by name or path')} bind:value={filter} />
    <label><input type="checkbox" bind:checked={tags} disabled={local?.startsWith('tag:')} /> {t('Tags')}</label>
    <label><input type="checkbox" bind:checked={attachments} disabled={Boolean(local && graph?.nodes.get(local)?.kind === 'attachment')} /> {t('Attachments')}</label>
    {#if host.supportsUnresolvedLinks}
      <label><input type="checkbox" bind:checked={unresolved} /> {t('Unresolved links')}</label>
    {/if}
    <select aria-label={t('Orphan filter')} bind:value={orphans}>
      <option value="all">{t('Show all nodes')}</option>
      <option value="hide">{t('Hide orphans')}</option>
      <option value="only">{t('Only orphans')}</option>
    </select>
    {#if layouts.length}
      <label>{t('Graph layout')} <select value={layout?.id ?? ''} onchange={(event) => layoutId = event.currentTarget.value}>
        <option value="">{t('Default')}</option>
        {#each layouts as item (item.id)}<option value={item.id}>{item.title}</option>{/each}
      </select></label>
    {/if}
    {#if local}
      <label>{t('Hops')} <select bind:value={hops}>
        {#each [1, 2, 3, 4, 5] as depth (depth)}<option value={depth}>{depth}</option>{/each}
      </select></label>
      {#if !$following}<button class="secondary" onclick={showVault}>{t('Show project graph')}</button>{/if}
    {/if}
    {#if host.bookmarkGraph && (!center || (local && graph?.nodes.get(local)?.kind === 'note'))}
      <button class="secondary" disabled={index?.busy} onclick={() => host.bookmarkGraph?.({ path: local, view: savedView?.name })}>
        {host.t?.(bookmarkLabel) ?? bookmarkLabel}
      </button>
    {/if}
    <button class="secondary" disabled={index?.busy} onclick={refreshProject}>{t('Refresh graph')}</button>
  </div>
  <details>
    <summary>{t('Display and forces')}</summary>
    <GraphDisplayControls bind:value={display} {t} customLayout={Boolean(layout)} />
  </details>
  <GraphColorGroups validate={host.validateSearch} {groups} errors={groupErrors} onsave={setGroups} />
  {#if error}<p role="alert">{error}</p>{/if}
  {#if view && graph && nodes}
    <p class="summary muted" role="status">{view.nodes.length} {view.nodes.length === 1 ? 'node' : 'nodes'} · {view.edges.length} {view.edges.length === 1 ? 'connection' : 'connections'}{index?.missed ? ` · ${index?.missed} index entries unavailable` : ''}{building || index?.indexing ? ' · Updating…' : ''}</p>
    {#if local}<p class="scope">{t('Near')} <strong>{graph.nodes.get(local)?.label}</strong></p>{/if}
    {#if view.nodes.length}
      <div class="graph-layout">
        <SpatialView label={local ? 'Local graph' : 'Project graph'} {nodes} edges={view.edges} {focusNode} hardwareAcceleration={appearance.hardwareAcceleration}
          graph={{ colors: nodeColors, selected: active?.id, unresolved: unresolvedMarks, edgeThickness: appearanceOptions.edgeThickness,
            arrowheads: appearanceOptions.arrowheads, onselect: (id) => activateNode(id, true) }}>
          {#snippet card(id)}
            {@const node = graph?.nodes.get(id)}
            {#if node}
              {@const name = 'path' in node ? node.path : node.kind === 'unresolved' ? node.target : node.label}
              <button class="graph-node" class:tag={node.kind === 'tag'} class:attachment={node.kind === 'attachment'}
                class:unresolved={node.kind === 'unresolved'} class:center={id === local}
                aria-label={t('Select') + ' ' + name} title={name}
                aria-pressed={id === active?.id} style:border-color={nodeColors.get(id)} onclick={() => activateNode(id)}>{node.label}</button>
            {/if}
          {/snippet}
        </SpatialView>
        <aside class="inspector" aria-label={t('Node connections')}>
          {#if active}
            <h3>{active.label}</h3>
            {#if 'path' in active && active.path !== host.fileName(active.path)}<p class="muted path">{active.path}</p>{/if}
            {#if active.kind === 'unresolved'}
              <p class="muted path">{t('Unresolved wikilink')}: {active.target}</p>
            {/if}
            <div class="actions">
              {#if 'path' in active}
                <button class="secondary" onclick={() => onopen(active.path)}>{t('Open')} {active.kind === 'note' ? 'note' : 'attachment'}</button>
              {:else if active.kind === 'tag'}<button class="secondary" onclick={() => ontag(active.tag)}>{t('Browse tag')}</button>{/if}
               {#if !$following && active.kind !== 'unresolved' && active.id !== local}<button class="secondary" onclick={() => showNearby(active.id)}>{t('Explore nearby')}</button>{/if}
            </div>
            <p>{related.length} {related.length === 1 ? 'connection' : 'connections'}</p>
            {#if related.length}
              <ul>
                {#each related.slice(0, connectionLimit) as node (node.id)}
                  <li><button title={'path' in node ? node.path : node.kind === 'unresolved' ? node.target : node.label}
                    onclick={() => followNode(node.id)}>{node.label}</button></li>
                {/each}
              </ul>
              {#if related.length > connectionLimit}<button class="secondary" onclick={() => connectionLimit += 25}>{t('Show more connections')}</button>{/if}
            {/if}
          {:else}<p class="muted">{t('Select a node to see its links.')}</p>{/if}
        </aside>
      </div>
    {:else}<p class="muted">{t('No matching nodes.')}</p>{/if}
  {:else if !error}
    <p class="muted" role="status">{index?.indexing ? 'Indexing project…' : 'Building graph…'}</p>
  {/if}
</div>

<style>
  .explorer { display: flex; flex-direction: column; gap: 7px; padding: 0 16px 12px; min-height: 365px; height: min(690px, 74vh); }
  .explorer.in-pane { height: 100%; min-height: 0; overflow: auto; padding-top: 12px; }
  .toolbar, .toolbar label, .actions { display: flex; align-items: center; gap: 6px; }
  .toolbar, .actions { flex-wrap: wrap; }
  input[type='search'] { width: min(225px, 100%); }
  p, h3 { margin: 0; }
  .summary, .scope, .inspector { font-size: .87rem; }
  .graph-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(140px, 210px); gap: 10px; flex: 1; min-height: 230px; }
  .inspector { overflow: auto; min-width: 0; padding: 9px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); overflow-wrap: anywhere; }
  .inspector .path { margin-top: 4px; }
  .actions { margin: 7px 0; }
  .inspector ul { list-style: none; padding: 0; margin: 4px 0; }
  .inspector li button { width: 100%; text-align: start; padding: 4px 6px; border-radius: 4px; overflow-wrap: anywhere; }
  .inspector li button:hover, .inspector li button:focus-visible { background: var(--highlight); }
  .graph-node { display: block; width: 100%; height: 100%; padding: 0 8px; border: 2px solid var(--line);
    border-radius: 18px; background: var(--surface); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .graph-node.tag { border-color: var(--accent); }
  .graph-node.attachment { border-style: dashed; }
  .graph-node.unresolved { border-style: dotted; color: var(--muted); }
  .graph-node:hover, .graph-node:focus-visible, .graph-node.center { background: var(--highlight); }
  .graph-node[aria-pressed='true'], .graph-node.center { outline: 2px solid var(--accent); outline-offset: 2px; }
  @media (max-width: 670px) {
    .graph-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(150px, 1fr) minmax(60px, 130px); }
  }
</style>
