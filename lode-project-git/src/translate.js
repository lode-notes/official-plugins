import { createTranslator } from '../../shared/translate.js';
import en from './locales/en.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };

export const t = createTranslator({ en, es });

// The native helper sends English messages; older helpers and saved schedules do too.
export function translateGitMessage(message) {
  const published = /^Published to (.+)\.$/u.exec(message);
  if (published) return t('Published to {upstream}.', { upstream: published[1] });
  const startFailure = /^Could not start Git: ([\s\S]+)$/u.exec(message);
  if (startFailure) return t('Could not start Git: {reason}', { reason: startFailure[1] });
  const gitFailure = /^Git failed \((.+)\)\.$/u.exec(message);
  if (gitFailure) return t('Git failed ({status}).', { status: gitFailure[1] });
  const connectFailure = /^The commit reached the remote\. Connecting the upstream failed\. ([\s\S]+)$/u.exec(message);
  if (connectFailure) return t('The commit reached the remote. Connecting the upstream failed. {reason}', { reason: connectFailure[1] });
  const stageFailure = /^The result is in the working tree, but Git could not stage it\. Reopen the conflict to retry\.\n([\s\S]+)$/u.exec(message);
  if (stageFailure) return t('The result is in the working tree, but Git could not stage it. Reopen the conflict to retry.\n{reason}', { reason: stageFailure[1] });
  return Object.hasOwn(en, message) ? t(message) : message;
}
