import { activateCompletions } from './writing-completions.js';
import { activateSpellCheck } from './spell-check.js';
import { activatePronunciation } from './pronunciation-editor.js';
import { activatePhoneticReview } from './phonetic-review.js';

export function activate(api) {
  activateSpellCheck(api);
  activatePronunciation(api);
  activatePhoneticReview(api);
  return activateCompletions(api);
}
