<script lang="ts">
  import { onDestroy } from 'svelte';
  import CanvasEditor from './CanvasEditor.svelte';
  import CanvasPreview from './CanvasPreview.svelte';
  import type { CanvasDraft } from './canvas-document';
  import type { CanvasMountContext, ProjectFiles, VisualWorkspaceHost } from './host';

  let { host, context, files, drafts, editors }: {
    host: VisualWorkspaceHost; context: CanvasMountContext; files?: ProjectFiles;
    drafts: Map<string, CanvasDraft>; editors: Set<string>;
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

  onDestroy(preview);
</script>

{#if editing && files}
  <CanvasEditor {host} {context} {files} {drafts} onpreview={preview} />
{:else}
  <CanvasPreview {host} {context} {editError} onedit={!context.embedded && files?.replace ? edit : undefined} />
{/if}
