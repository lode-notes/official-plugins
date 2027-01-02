<script lang="ts">
  import { t } from './translate.js';
  import { onMount, tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { Readable } from 'svelte/store';
  import { defaultFlashcards, minute, templateDate, type FlashcardSettings } from './settings';
  import { FlashcardIndex, type Flashcard, type ParseMarkdown } from './cards';
  import type { NoteIndex, ProjectTag } from './plugin';
  import { loadReviews, recordReview, reviewActivity, timeBudgetReached, undoReview, type RatingUndo } from './reviews';
  import { dueFlashcards, intervalLabel, ratings, reviewInterval } from './schedule';
  import type { Rating, Review } from './schedule';

  let { watchIndex, tagStore, parse, project, initialTag, settings = defaultFlashcards, onopen }: {
    watchIndex: (listener: (index: NoteIndex) => void) => () => void;
    tagStore: Readable<readonly ProjectTag[]>;
    parse: ParseMarkdown; project: string; initialTag?: string; onopen: (card: Flashcard) => Promise<void>;
    settings?: FlashcardSettings;
  } = $props();
  const index = new FlashcardIndex((source) => parse(source));
  let snapshot = $state.raw<NoteIndex>({ documents: [], indexing: true });
  const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const deck = $derived(index.read(snapshot.documents));
  let tag = $state(untrack(() => initialTag ?? ''));
  const tags = $derived([...$tagStore].sort((a, b) => a.name.localeCompare(b.name)));
  const cards = $derived.by(() => {
    if (!tag) return deck.cards;
    const paths = new Set(tags.find(({ key }) => key === tag)?.paths);
    return deck.cards.filter((card) => paths.has(card.path));
  });
  let reviews = $state.raw(new Map<string, Review>());
  let now = $state(Date.now());
  let activity = $state.raw({ day: '', fresh: 0, repeat: 0, spentMs: 0 });
  const today = $derived(templateDate(new Date(now)));
  let loading = $state(true);
  let ready = $state(false);
  let saving = $state(false);
  let error = $state('');
  const ratingLabels = { Again: t('Again'), Hard: t('Hard'), Good: t('Good'), Easy: t('Easy') };
  let notice = $state('');
  let practicing = $state(false);
  const practiced = new SvelteSet<string>();
  let revealed = $state.raw<Flashcard>();
  let lastRating = $state.raw<RatingUndo>();
  let practiceButton = $state<HTMLButtonElement>();
  let nextButton = $state<HTMLButtonElement>();
  let revealButton = $state<HTMLButtonElement>();
  let gradeButtons = $state<HTMLDivElement>();
  let undoButton = $state<HTMLButtonElement>();
  let mounted = false;
  let shownAt: number | undefined;
  let elapsedMs = 0;

  const allDue = $derived(dueFlashcards(cards, reviews, now, settings.order));
  const spentMs = $derived(activity.day === today ? activity.spentMs : 0);
  const outOfTime = $derived(timeBudgetReached(settings, spentMs));
  const due = $derived.by(() => {
    if (outOfTime) return [];
    let fresh = activity.day === today ? activity.fresh : 0;
    let repeat = activity.day === today ? activity.repeat : 0;
    return allDue.filter(({ id }) => reviews.has(id)
      ? !settings.reviewLimit || repeat++ < settings.reviewLimit : !settings.newLimit || fresh++ < settings.newLimit);
  });
  const queue = $derived(practicing ? cards.filter(({ id }) => !practiced.has(id)) : due);
  const card = $derived(queue.find(({ id }) => id === revealed?.id) ?? queue[0]);
  const timedCard = $derived(ready && !practicing ? card?.id : undefined);
  const showingAnswer = $derived(Boolean(card && revealed?.id === card.id && revealed.question === card.question && revealed.answer === card.answer));
  const nextDue = $derived.by(() => {
    let earliest = Infinity;
    for (const { id } of cards) {
      const review = reviews.get(id);
      if (review && review.dueAt > now) earliest = Math.min(earliest, review.dueAt);
    }
    return earliest;
  });

  async function openSource(card: Flashcard) {
    try { await onopen(card); }
    catch (failure) { if (mounted) error = failure instanceof Error ? failure.message : String(failure); }
  }

  function updateClock() { now = Date.now(); }

  function startTiming() {
    elapsedMs = 0;
    shownAt = timedCard && !document.hidden ? performance.now() : undefined;
  }

  function updateVisibility() {
    if (shownAt !== undefined) elapsedMs += performance.now() - shownAt;
    shownAt = timedCard && !document.hidden ? performance.now() : undefined;
    updateClock();
  }

  $effect(startTiming);

  $effect(() => {
    const day = today;
    const current = project;
    let active = true;
    void reviewActivity(current, day).then((counts) => {
      if (active) activity = { day, ...counts };
    }).catch(() => {});
    return () => { active = false; };
  });

  async function load() {
    loading = true;
    error = '';
    try {
      const saved = await loadReviews(project);
      if (!mounted) return;
      reviews = saved;
      updateClock();
      ready = true;
    } catch { if (mounted) error = t('Could not read saved reviews.'); }
    finally { if (mounted) loading = false; }
  }

  onMount(() => {
    const stop = watchIndex((value) => { snapshot = value; });
    mounted = true;
    void load();
    const timer = setInterval(updateClock, 15_000);
    return () => { mounted = false; stop(); clearInterval(timer); };
  });

  function resetQueue() {
    practiced.clear();
    revealed = undefined;
    notice = '';
  }

  function togglePractice() {
    practicing = !practicing;
    error = '';
    resetQueue();
  }

  async function reveal() {
    if (!card) return;
    revealed = card;
    notice = '';
    await tick();
    (nextButton ?? gradeButtons?.querySelector('button'))?.focus();
  }

  async function advancePractice() {
    if (!practicing || !card || !showingAnswer) return;
    practiced.add(card.id);
    revealed = undefined;
    await tick();
    (revealButton ?? practiceButton)?.focus();
  }

  async function grade(rating: Rating) {
    if (practicing || !card || !showingAnswer || saving) return;
    const { id } = card;
    const duration = Math.round(elapsedMs + (shownAt === undefined ? 0 : performance.now() - shownAt));
    saving = true;
    error = '';
    notice = '';
    try {
      const result = await recordReview(project, id, reviews.get(id), rating, Date.now(), duration, settings);
      if (!mounted) return;
      updateSchedule(id, result.review);
      activity = { day: result.day, ...result.activity };
      revealed = undefined;
      updateClock();
      if (result.undo) lastRating = result.undo;
      if (result.status === 'stale') notice = t('The card schedule changed in another window.');
      if (result.status === 'limited' && due.length) notice = t('You reached today’s limit for this card.');
    } catch { if (mounted) error = t('Could not save the review. Try rating this card again.'); }
    finally { if (mounted) saving = false; }
    await tick();
    (revealButton ?? undoButton)?.focus();
  }

  function updateSchedule(id: string, review: Review | undefined) {
    const updated = new Map(reviews);
    if (review) updated.set(id, review);
    else updated.delete(id);
    reviews = updated;
  }

  async function undo() {
    if (!lastRating || saving || practicing) return;
    const rating = lastRating;
    saving = true;
    error = notice = '';
    try {
      const result = await undoReview(project, rating);
      if (!mounted) return;
      lastRating = undefined;
      updateSchedule(rating.id, result.review);
      if (activity.day === rating.day) activity = { day: rating.day, ...result.activity };
      updateClock();
      if (result.status === 'saved') {
        revealed = due.find(({ id }) => id === rating.id);
        startTiming();
        notice = t('Rating undone.');
      } else {
        notice = t('The card schedule changed in another window. The rating could not be undone.');
      }
    } catch { if (mounted) error = t('Could not undo the rating. Try again.'); }
    finally { if (mounted) saving = false; }
    await tick();
    (gradeButtons?.querySelector('button') ?? revealButton ?? practiceButton)?.focus();
  }
</script>

<svelte:window onfocus={updateClock} />
<svelte:document onvisibilitychange={updateVisibility} />

<div class="review">
  {#if loading}
    <p role="status">{t('Loading review schedule…')}</p>
  {:else if !ready}
    <p class="modal-error" role="alert">{error}</p>
    <button class="secondary" onclick={load}>{t('Retry')}</button>
  {:else}
    <label for="flashcard-tag">{practicing ? t('Practice tag') : t('Review tag')}</label>
    <select id="flashcard-tag" bind:value={tag} disabled={saving} onchange={resetQueue}>
      <option value="">{t('All tags')}</option>
      {#each tags as { key, name } (key)}<option value={key}>#{name}</option>{/each}
    </select>
    <button class="secondary" type="button" bind:this={practiceButton} disabled={saving} onclick={togglePractice}>
      {practicing ? t('Back to review') : t('Practice by tag')}
    </button>
    <p class="muted" role="status">
      {practicing ? t('{count} left to practice', { count: queue.length }) : t('{count} due', { count: queue.length })}
      · {cards.length === 1 ? t('1 card') : t('{count} cards', { count: cards.length })}
      {#if snapshot.indexing} · {t('Indexing notes…')}{/if}
    </p>
    {#if !practicing && settings.dailyMinutes}
      <p class="muted">{t('{count} min left in today’s time budget.', { count: Math.max(0, Math.ceil(settings.dailyMinutes - spentMs / minute)) })}</p>
    {/if}
    {#if !practicing && lastRating}
      <button class="secondary" type="button" bind:this={undoButton} disabled={saving} onclick={undo}>{t('Undo last rating')}</button>
    {/if}
    {#if deck.conflicts}
      <p class="muted">{deck.conflicts === 1
        ? t('One card ID has conflicting copies. Remove the copied marker to save a separate card.')
        : t('{count} card IDs have conflicting copies. Remove the copied marker to save a separate card.', { count: deck.conflicts })}</p>
    {/if}
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
    {#if card}
      <article class="flashcard" aria-label={t('Current flashcard')}>
        <h3>{card.question}</h3>
        {#if showingAnswer}<p class="answer">{card.answer}</p>{/if}
      </article>
      {#if showingAnswer && practicing}
        <button class="primary" type="button" bind:this={nextButton} onclick={advancePractice}>
          {queue.length === 1 ? t('Finish practice') : t('Next card')}
        </button>
      {:else if showingAnswer}
        <div class="grades" role="group" aria-label={t('Rate your recall')} bind:this={gradeButtons}>
          {#each ratings as rating (rating)}
            <button type="button" class:primary={rating === 'Good'} class:secondary={rating !== 'Good'} disabled={saving} onclick={() => grade(rating)}>
              {ratingLabels[rating]}
              {#if settings.showIntervals}<small>{intervalLabel(reviewInterval(rating, reviews.get(card.id)?.interval, settings.preset))}</small>{/if}
            </button>
          {/each}
        </div>
      {:else}
        <button class="primary" type="button" bind:this={revealButton} onclick={reveal}>{t('Reveal answer')}</button>
      {/if}
      <button class="source muted" type="button" disabled={saving} title={card.path} onclick={() => void openSource(card)}>{t('Open {note}', { note: card.path.split('/').at(-1)?.replace(/\.md$/i, '') })}</button>
    {:else if !snapshot.indexing && !deck.cards.length}
      <p>{t('On a note line, run')} <strong>{t('Turn line into flashcard')}</strong>.</p>
    {:else if practicing}
      {#if !snapshot.indexing}
        <p>{cards.length ? t('Practice complete.') : t('No flashcards match this tag.')}</p>
      {/if}
    {:else if outOfTime}
      <p>{t('You reached today’s time budget. You can still practice by tag.')}</p>
    {:else if allDue.length}
      <p>{t('You reached today’s limit. More cards will be available tomorrow.')}</p>
    {:else if Number.isFinite(nextDue)}
      <p>{t('No cards are due. Next review: {date}.', { date: time.format(nextDue) })}</p>
    {/if}
  {/if}
</div>

<style>
  .review { display: grid; gap: 10px; }
  .flashcard { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 16px; overflow-wrap: anywhere; }
  h3 { margin: 0; font-size: 1.15rem; }
  .flashcard .answer { border-top: 1px solid var(--line); margin-top: 12px; padding-top: 12px; }
  .grades { display: grid; grid-template-columns: repeat(auto-fit, minmax(5rem, 1fr)); gap: 6px; }
  .grades button { display: grid; justify-self: stretch; justify-items: center; gap: 2px; }
  .grades small { font-size: .75rem; }
  .source { max-width: 100%; overflow-wrap: anywhere; text-align: start; }
  .source:hover { text-decoration: underline; }
</style>
