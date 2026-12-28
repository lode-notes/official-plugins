import { activateCompletions } from './writing-completions.js';
import { activateSpellCheck } from './spell-check.js';

export function activate(api) {
  activateSpellCheck(api);
  return activateCompletions(api);
}
