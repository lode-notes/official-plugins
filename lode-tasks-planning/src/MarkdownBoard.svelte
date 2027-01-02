<script lang="ts">
  import { t } from './translate';
  import { onMount, tick } from 'svelte';
  import { parseMarkdownBoard, moveBoardCard, type CardPosition, type MarkdownBoard } from './markdown-board';
  import type { NoteAccess } from './state.svelte';

  let { notes, path }: { notes: Pick<NoteAccess, 'read' | 'refresh' | 'update'>; path: string } = $props();
  let board = $state.raw<MarkdownBoard>();
  let moving = $state.raw<CardPosition>();
  let dragging = $state.raw<CardPosition>();
  let target = $state('');
  let destinationInput = $state<HTMLSelectElement>();
  let busy = $state(true);
  let error = $state('');
  let feedback = $state('');

  const cardLabel = (text: string) => text.split(/\r?\n/u, 1)[0].trim() || t('Untitled card');
  const message = (failure: unknown) => failure instanceof Error ? failure.message : String(failure);
  const isSamePosition = (from: CardPosition, to: CardPosition) =>
    from.lane === to.lane && (to.index === from.index || to.index === from.index + 1);

  async function load(refresh = false) {
    busy = true;
    error = '';
    try {
      if (refresh) await notes.refresh();
      board = parseMarkdownBoard(await notes.read(path));
    } catch (failure) {
      board = undefined;
      error = message(failure);
    } finally {
      busy = false;
    }
  }

  onMount(() => { void load(); });

  async function selectCard(from: CardPosition) {
    moving = from;
    target = '';
    await tick();
    destinationInput?.focus();
  }

  async function move(from: CardPosition, to: CardPosition) {
    if (busy || !board || isSamePosition(from, to)) return;
    const source = moveBoardCard(board, from, to);
    if (source === board.source) return;
    const title = board.lanes[to.lane].title;
    busy = true;
    error = feedback = '';
    moving = undefined;
    try {
      await notes.update(path, board.source, source);
      board = parseMarkdownBoard(source);
      feedback = `Card moved to ${title}.`;
    } catch (failure) {
      error = `Could not move card. ${message(failure)}`;
    } finally {
      busy = false;
    }
  }

  function dragStart(event: DragEvent, from: CardPosition) {
    if (busy || !event.dataTransfer) { event.preventDefault(); return; }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-lode-markdown-board-card', 'card');
    dragging = from;
  }

  function drop(event: DragEvent, lane: number, end: number) {
    if (!dragging) return;
    event.preventDefault();
    const from = dragging;
    dragging = undefined;
    const card = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-card-index]') : null;
    const bounds = card?.getBoundingClientRect();
    const index = card && bounds ? Number(card.dataset.cardIndex) + Number(event.clientY > bounds.top + bounds.height / 2) : end;
    void move(from, { lane, index });
  }
</script>

<div class="markdown-board">
  {#if error}
    <p role="alert" class="board-error">{error}</p>
    <p><button type="button" onclick={() => void load(true)}>{t('Reload board')}</button></p>
  {/if}
  {#if feedback}<p role="status">{feedback}</p>{/if}
  {#if !board}
    {#if busy}<p role="status">{t('Reading Markdown board…')}</p>
    {:else if !error}<p>{t('This note does not have Markdown board frontmatter.')}</p>{/if}
  {:else if !board.lanes.length}
    <p>{t('This board has no columns. Add a level-two heading in the Markdown note to create a column.')}</p>
  {:else}
    {#if moving}
      {@const from = moving}
      <form onsubmit={(event) => {
        event.preventDefault();
        if (!target) return;
        const [lane, index] = target.split(':').map(Number);
        void move(from, { lane, index });
      }}>
        <label>
          {t('Move')} {cardLabel(board.lanes[from.lane].cards[from.index].text)}
          <select aria-label={t('Destination')} bind:this={destinationInput} bind:value={target}>
            <option value="" disabled>{t('Choose a position')}</option>
            {#each board.lanes as lane, laneIndex}
              <optgroup label={lane.title}>
                {#each lane.cards as card, index}
                  {#if !isSamePosition(from, { lane: laneIndex, index })}
                    <option value={`${laneIndex}:${index}`}>{t('Before')} {cardLabel(card.text)}</option>
                  {/if}
                {/each}
                {#if !isSamePosition(from, { lane: laneIndex, index: lane.cards.length })}
                  <option value={`${laneIndex}:${lane.cards.length}`}>{t('End of')} {lane.title}</option>
                {/if}
              </optgroup>
            {/each}
          </select>
        </label>
        <button type="submit" disabled={!target || busy}>{t('Move card')}</button>
        <button type="button" onclick={() => { moving = undefined; }}>{t('Cancel')}</button>
      </form>
    {/if}
    <div class="board-lanes">
      {#each board.lanes as lane, laneIndex}
        <section aria-label={lane.title} class="board-lane" class:dragging={Boolean(dragging)}
          ondragover={(event) => {
            if (!dragging) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
          }}
          ondrop={(event) => drop(event, laneIndex, lane.cards.length)}>
          <h3>{lane.title} <span>{lane.cards.length}</span></h3>
          {#each lane.cards as card, index}
            <button type="button" class="board-card" class:checked={card.checked} disabled={busy}
              aria-label={card.checked ? t('Move {card} (completed)', { card: cardLabel(card.text) }) : t('Move {card}', { card: cardLabel(card.text) })}
              data-card-index={index} draggable={!busy}
              ondragstart={(event) => dragStart(event, { lane: laneIndex, index })}
              ondragend={() => { dragging = undefined; }}
              onclick={() => void selectCard({ lane: laneIndex, index })}>
              <span aria-hidden="true">{card.checked ? '☑' : '☐'}</span>
              <span>{card.text || t('Untitled card')}</span>
            </button>
          {/each}
        </section>
      {/each}
    </div>
  {/if}
</div>

<style>
  .markdown-board { min-width: 0; }
  .markdown-board p { margin: 0 0 0.75rem; }
  .board-error { color: var(--error, var(--text)); }
  form, label { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; }
  form { margin-bottom: 0.75rem; }
  select { max-width: min(100%, 20rem); }
  .board-lanes { display: flex; gap: 0.75rem; overflow-x: auto; padding: 0.125rem 0.125rem 0.75rem; }
  .board-lane { flex: 1 0 min(15rem, 82%); min-width: 0; min-height: 6rem; padding: 0.625rem; border: 1px solid var(--line); border-radius: 0.5rem; background: var(--panel); }
  .board-lane.dragging:hover { border-color: var(--accent); }
  h3 { margin: 0 0 0.625rem; font-size: 0.92rem; overflow-wrap: anywhere; }
  h3 span { margin-inline-start: 0.3rem; color: var(--muted); font-weight: normal; }
  .board-card { display: flex; align-items: baseline; gap: 0.45rem; width: 100%; min-height: 2.5rem; padding: 0.5rem; margin-bottom: 0.45rem; text-align: start; white-space: pre-wrap; overflow-wrap: anywhere; cursor: grab; }
  .board-card:last-child { margin-bottom: 0; }
  .board-card.checked > :first-child { color: var(--accent); }
</style>
