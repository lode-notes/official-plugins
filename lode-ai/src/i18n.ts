import type { AiConnectionHost } from './host';
import { createTranslator } from '../../shared/translate.js';

const catalogs = import.meta.glob<Record<string, string>>('./locales/*.json', {
  eager: true, import: 'default',
});

export const t = createTranslator(Object.fromEntries(Object.entries(catalogs).map(([path, messages]) =>
  [path.slice('./locales/'.length, -'.json'.length), messages])));

export function translate(host: AiConnectionHost, message: string, values?: Record<string, string>) {
  const language = host.language ?? document.documentElement.lang;
  const text = catalogs[`./locales/${language}.json`]?.[message];
  if (!text && host.t) return host.t(message, values);
  return (text ?? message).replace(/\{(\w+)\}/g, (match, key) => values?.[key] ?? match);
}
