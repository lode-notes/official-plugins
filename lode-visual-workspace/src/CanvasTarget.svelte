<script lang="ts">
  import type { VisualWorkspaceHost } from './host';

  let { host, path, subpath, onchange }: {
    host: VisualWorkspaceHost; path: string; subpath: string; onchange(value: string): void;
  } = $props();
  const t = (message: string) => host.t?.(message) ?? message;
  let source = $state<string>();
  const targets = $derived(source === undefined ? undefined : host.canvasTargets?.(source));
  const currentListed = $derived(targets?.headings.some(({ value }) => value === subpath)
    || targets?.blocks.some(({ value }) => value === subpath));

  $effect(() => {
    const controller = new AbortController();
    const stop = host.watchCanvasNote?.(path, controller.signal, (value) => { source = value; });
    return () => { controller.abort(); stop?.(); };
  });
</script>

<label>{t('Heading or block')}
  {#if targets}
    <select value={subpath} onchange={(event) => onchange(event.currentTarget.value)}>
      <option value="">{t('Whole note')}</option>
      {#if subpath && !currentListed}<option value={subpath}>{subpath}</option>{/if}
      {#if targets.headings.length}
        <optgroup label={t('Headings')}>
          {#each targets.headings as { value, label } (value)}<option {value}>{label}</option>{/each}
        </optgroup>
      {/if}
      {#if targets.blocks.length}
        <optgroup label={t('Blocks')}>
          {#each targets.blocks as { value, label } (value)}<option {value}>{label}</option>{/each}
        </optgroup>
      {/if}
    </select>
  {:else}
    <input type="text" value={subpath} placeholder="#Heading" onchange={(event) => {
      const value = event.currentTarget.value.trim();
      onchange(value && !value.startsWith('#') ? `#${value}` : value);
    }} />
  {/if}
</label>

<style>
  label { display: grid; gap: 3px; flex: 1 1 125px; min-width: 0; color: var(--muted); font-size: .83rem; }
  input, select { width: 100%; min-width: 0; }
</style>
