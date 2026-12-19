export const reviewPresets = { frequent: 'Frequent', balanced: 'Balanced', relaxed: 'Relaxed' } as const;
export interface FlashcardSettings { newLimit: number; reviewLimit: number; preset: keyof typeof reviewPresets }
export const defaultFlashcards: FlashcardSettings = { newLimit: 0, reviewLimit: 0, preset: 'balanced' };

// Continue using the project preferences saved by the built-in reviewer.
const key = (project: string) => 'lode.built-in-settings.v1.' + JSON.stringify([project, 'flashcards']);

function validate({ newLimit, reviewLimit, preset }: FlashcardSettings) {
  const valid = (limit: number) => Number.isInteger(limit) && limit >= 0 && limit <= 10_000;
  if (!valid(newLimit) || !valid(reviewLimit) || !Object.hasOwn(reviewPresets, preset)) {
    throw new Error('Choose a preset and daily limits between 0 and 10,000.');
  }
  return { newLimit, reviewLimit, preset };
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
