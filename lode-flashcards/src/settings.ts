import { t } from './translate.js';
export const reviewPresets = { frequent: t('Frequent'), balanced: t('Balanced'), relaxed: t('Relaxed') } as const;
export const reviewOrders = { due: t('Oldest due first'), new: t('New cards first'), note: t('Note order') } as const;
export interface FlashcardSettings {
  newLimit: number;
  reviewLimit: number;
  dailyMinutes: number;
  preset: keyof typeof reviewPresets;
  order: keyof typeof reviewOrders;
  showIntervals: boolean;
}
export const defaultFlashcards: FlashcardSettings = {
  newLimit: 0, reviewLimit: 0, dailyMinutes: 0, preset: 'balanced', order: 'due', showIntervals: true,
};
export const minute = 60_000;

// Continue using the project preferences saved by the built-in reviewer.
const key = (project: string) => 'lode.built-in-settings.v1.' + JSON.stringify([project, 'flashcards']);

function validate({ newLimit, reviewLimit, dailyMinutes = 0, preset, order, showIntervals }: FlashcardSettings): FlashcardSettings {
  const valid = (limit: number) => Number.isInteger(limit) && limit >= 0 && limit <= 10_000;
  if (!valid(newLimit) || !valid(reviewLimit) || !Object.hasOwn(reviewPresets, preset)) {
    throw new Error(t('Choose a preset and daily limits between 0 and 10,000.'));
  }
  if (!Number.isInteger(dailyMinutes) || dailyMinutes < 0 || dailyMinutes > 1440) {
    throw new Error(t('Choose a daily time budget between 0 and 1,440 minutes.'));
  }
  return {
    newLimit, reviewLimit, dailyMinutes, preset,
    order: Object.hasOwn(reviewOrders, order) ? order : defaultFlashcards.order,
    showIntervals: showIntervals !== false,
  };
}

export function loadSettings(project: string): FlashcardSettings {
  try { return validate(JSON.parse(localStorage.getItem(key(project)) ?? 'null')); }
  catch { return { ...defaultFlashcards }; }
}

export function saveSettings(project: string, settings: FlashcardSettings) {
  localStorage.setItem(key(project), JSON.stringify(validate(settings)));
}

export function templateDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${month}-${day}`;
}
