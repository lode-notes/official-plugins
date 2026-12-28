<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { Writable } from 'svelte/store';
  import CanvasEditor from './CanvasEditor.svelte';
  import CanvasPreview from './CanvasPreview.svelte';
  import type { CanvasDraft, CanvasScene } from './canvas-document';
  import type { CanvasMountContext, ProjectFiles, VisualWorkspaceHost } from './host';

  let { host, context, files, drafts, editors, clipboard, editOnOpen }: {
    host: VisualWorkspaceHost; context: CanvasMountContext; files?: ProjectFiles;
    drafts: Map<string, CanvasDraft>; editors: Set<string>; clipboard: Writable<CanvasScene | undefined>;
    editOnOpen: boolean;
  } = $props();
  let editing = $state(false);
  let editError = $state('');

  function edit() {
    if (editors.has(context.path)) { editError = 'This canvas is already being edited in another pane.'; return; }
    editors.add(context.path);
    editError = '';
    editing = true;
  }

  function preview() {
    if (editing) editors.delete(context.path);
    editing = false;
  }

  onMount(() => {
    if (editOnOpen && !context.embedded && files?.replace && !editors.has(context.path)) edit();
  });
  onDestroy(preview);
</script>

{#if editing && files}
  <CanvasEditor {host} {context} {files} {drafts} {clipboard} onpreview={preview} />
{:else}
  <CanvasPreview {host} {context} {files} {editError} onedit={!context.embedded && files?.replace ? edit : undefined} />
{/if}
