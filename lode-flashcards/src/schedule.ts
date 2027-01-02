import { t } from './translate.js';
import type { Flashcard } from './cards';
import { minute, type FlashcardSettings } from './settings';

export const ratings = ['Again', 'Hard', 'Good', 'Easy'] as const;
export type Rating = typeof ratings[number];

export interface Review {
  dueAt: number;
  interval: number;
  reviews: number;
  revision?: string;
}

const hour = 60 * minute;
const day = 24 * hour;

export function reviewInterval(rating: Rating, previous = 0, preset: FlashcardSettings['preset'] = 'balanced') {
  if (rating === 'Again') return 10 * minute;
  const factor = { frequent: 0.75, balanced: 1, relaxed: 1.25 }[preset];
  if (rating === 'Hard') return Math.max(12 * hour * factor, Math.round(previous * 0.6 * factor / minute) * minute);
  if (rating === 'Good') return Math.min(365 * day, Math.max(day, previous * 2) * factor);
  return Math.min(365 * day, Math.max(4 * day, previous * 3) * factor);
}

export function scheduleReview(rating: Rating, prior: Review | undefined, now: number, preset?: FlashcardSettings['preset']): Review {
  const interval = reviewInterval(rating, prior?.interval, preset);
  return { dueAt: now + interval, interval, reviews: (prior?.reviews ?? 0) + 1 };
}

export function dueFlashcards(cards: readonly Flashcard[], reviews: ReadonlyMap<string, Review>, now: number,
  order: FlashcardSettings['order'] = 'due') {
  const due = (id: string) => reviews.get(id)?.dueAt ?? now;
  return cards.filter(({ id }) => due(id) <= now).sort((a, b) => {
    if (order === 'new' && reviews.has(a.id) !== reviews.has(b.id)) return reviews.has(a.id) ? 1 : -1;
    if (order !== 'note' && due(a.id) !== due(b.id)) return due(a.id) - due(b.id);
    return a.path.localeCompare(b.path) || a.from - b.from;
  });
}

export function intervalLabel(interval: number) {
  if (interval < hour) return t('{count} min', { count: Math.round(interval / minute) });
  if (interval < day) return t('{count} hr', { count: Math.round(interval / hour) });
  return t('{count} d', { count: Number((interval / day).toFixed(1)) });
}
