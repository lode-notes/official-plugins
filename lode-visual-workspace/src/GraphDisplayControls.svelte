<script lang="ts">
  import { defaultGraphDisplay, displayRanges } from './settings';
  import type { GraphDisplay } from './settings';

  let { value = $bindable(), t, customLayout = false }: {
    value?: GraphDisplay; t: (message: string) => string; customLayout?: boolean;
  } = $props();
  const display = $derived(value ?? defaultGraphDisplay);

  function update<K extends keyof GraphDisplay>(key: K, next: GraphDisplay[K]) {
    value = { ...display, [key]: next };
  }
</script>

{#snippet slider(key: keyof typeof displayRanges, label: string)}
  {@const { min, max, step } = displayRanges[key]}
  <label>{label} <span class="muted">{display[key]}</span>
    <input type="range" aria-label={label} {min} {max} {step} value={display[key]}
      oninput={(event) => update(key, event.currentTarget.valueAsNumber)} />
  </label>
{/snippet}

<div class="display">
  {@render slider('nodeSize', t('Node size'))}
  {@render slider('edgeThickness', t('Edge thickness'))}
  <label><input type="checkbox" checked={display.arrowheads} onchange={(event) => update('arrowheads', event.currentTarget.checked)} />
    {t('Show arrowheads')}</label>
  <label><input type="checkbox" disabled={customLayout} checked={display.forceLayout && !customLayout}
    onchange={(event) => update('forceLayout', event.currentTarget.checked)} /> {t('Force-directed layout')}</label>
  {#if display.forceLayout && !customLayout}
    {@render slider('centerStrength', t('Center force'))}
    {@render slider('repelStrength', t('Repel force'))}
    {@render slider('linkStrength', t('Link force'))}
    {@render slider('linkDistance', t('Link distance'))}
  {/if}
  <button type="button" class="secondary" onclick={() => value = { ...defaultGraphDisplay }}>{t('Reset display and forces')}</button>
</div>

<style>
  .display { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 5px 12px; align-items: center; padding: 6px 0; }
  label:has(input[type='range']) { display: grid; grid-template-columns: 1fr auto; }
  input[type='range'] { grid-column: 1 / -1; width: 100%; min-width: 0; }
</style>
