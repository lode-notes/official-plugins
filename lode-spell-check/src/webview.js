import { activateCompletions } from './writing-completions.js';
import { activateSpellCheck } from './spell-check.js';
import { activatePronunciation } from './pronunciation-editor.js';

export function activate(api) {
  activateSpellCheck(api);
  activatePronunciation(api);
  return activateCompletions(api);
}
