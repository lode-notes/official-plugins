import { t } from './translate.js';
import { attachmentName, fileName, newNotePath, portableFolder } from '../../shared/project-workflows.ts';
import type { ExternalFolder } from './external-source';

export const inboxFileLimit = 100 * 1024 * 1024;
export const inboxTextLimit = 8 * 1024 * 1024;

export function decodeInboxText(bytes: Uint8Array) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error(t('Save the file as UTF-8 and retry.')); }
}

export const inboxFormats = [
  { value: 'pdf', label: t('PDF') }, { value: 'html', label: t('HTML') }, { value: 'markdown', label: t('Markdown') },
  { value: 'text', label: t('Plain text') }, { value: 'table', label: t('CSV or TSV') }, { value: 'image', label: t('Image') },
] as const;
export type InboxFormat = typeof inboxFormats[number]['value'];
export type RuleMatch = InboxFormat | 'any';
export type OcrMode = 'off' | 'auto' | 'always';

export interface InboxRule {
  id: string;
  name: string;
  match: RuleMatch;
  prefix: string;
  destination: string;
  ocr: OcrMode;
  language: string;
  linkOriginal: boolean;
  includeMetadata: boolean;
}

export const queueFilters = { all: t('All files'), unfinished: t('Unfinished files'), review: t('Needs review'), failed: t('Failed') } as const;
export const queueOrders = { source: t('Folder order'), newest: t('Newest first'), oldest: t('Oldest first') } as const;
export interface InboxQueueSettings {
  queueFilter: keyof typeof queueFilters;
  queueOrder: keyof typeof queueOrders;
}
export const defaultInboxQueue: InboxQueueSettings = { queueFilter: 'all', queueOrder: 'source' };

export interface InboxSettings extends InboxQueueSettings {
  folder: string;
  external?: ExternalFolder;
  automatic: boolean;
  paused: boolean;
  rules: InboxRule[];
}

export type InboxMetadata = Record<string, string | number>;

export interface InboxDraft {
  markdown: string;
  metadata: InboxMetadata;
  title: string;
  destination: string;
  linkOriginal: boolean;
  includeMetadata: boolean;
  notices: string[];
}

export const defaultInboxRule: InboxRule = {
  id: 'default', name: 'Default', match: 'any', prefix: '', destination: 'Imported',
  ocr: 'off', language: 'eng', linkOriginal: true, includeMetadata: true,
};

export function inboxFormat(path: string): InboxFormat | undefined {
  if (/\.pdf$/iu.test(path)) return 'pdf';
  if (/\.html?$/iu.test(path)) return 'html';
  if (/\.(?:md|markdown)$/iu.test(path)) return 'markdown';
  if (/\.txt$/iu.test(path)) return 'text';
  if (/\.(?:csv|tsv)$/iu.test(path)) return 'table';
  if (/\.(?:png|jpe?g|webp|bmp|gif)$/iu.test(path)) return 'image';
}

export function inboxDestination(input: string, watch: string) {
  const destination = portableFolder(input);
  const key = destination.normalize('NFC').toLowerCase();
  const base = watch.normalize('NFC').toLowerCase();
  if (base && (key === base || key.startsWith(base + '/'))) throw new Error(t('Choose a destination outside the watched folder.'));
  return destination;
}

export function inboxTitle(path: string) {
  const stem = fileName(path).replace(/\.[^.]+$/u, '');
  return attachmentName(stem).replace(/\s+/gu, ' ').slice(0, 145) || 'Imported file';
}

export function outputPath(title: string, destination: string, watch: string) {
  return newNotePath(title, inboxDestination(destination, watch));
}

export function matchingRule(path: string, format: InboxFormat, rules: readonly InboxRule[]) {
  return rules.find((rule) => (rule.match === 'any' || rule.match === format) &&
    fileName(path).normalize('NFC').toLowerCase().startsWith(rule.prefix.normalize('NFC').toLowerCase()));
}

function storedRule(value: unknown, ocrLanguages: Readonly<Record<string, string>>): InboxRule | undefined {
  if (!value || typeof value !== 'object') return;
  const rule = value as Partial<InboxRule>;
  if (typeof rule.id !== 'string' || !rule.id || typeof rule.name !== 'string' || !rule.name.trim() ||
      !(rule.match === 'any' || inboxFormats.some(({ value }) => value === rule.match))) return;
  try {
    return {
      id: rule.id, name: rule.name.trim().slice(0, 90), match: rule.match!,
      prefix: typeof rule.prefix === 'string' ? rule.prefix.slice(0, 145) : '',
      destination: portableFolder(typeof rule.destination === 'string' ? rule.destination : ''),
      ocr: rule.ocr === 'always' || rule.ocr === 'auto' ? rule.ocr : 'off',
      language: rule.language && Object.hasOwn(ocrLanguages, rule.language) ? rule.language : 'eng',
      linkOriginal: rule.linkOriginal !== false, includeMetadata: rule.includeMetadata !== false,
    };
  } catch { /* Ignore invalid saved rules. */ }
}

const settingsKey = (root: string) => 'lode.import-inbox.v1.' + JSON.stringify(root);

export function loadInboxSettings(root: string, ocrLanguages: Readonly<Record<string, string>>): InboxSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey(root)) ?? 'null') as Partial<InboxSettings> | null;
    const folder = portableFolder(typeof saved?.folder === 'string' ? saved.folder : '');
    const rules = Array.isArray(saved?.rules) ? saved.rules.flatMap((rule) => storedRule(rule, ocrLanguages) ?? []) : [defaultInboxRule];
    const external = saved?.external;
    return {
      folder, external: typeof external?.id === 'string' && typeof external.name === 'string' ? external : undefined,
      automatic: saved?.automatic === true, paused: saved?.paused === true,
      queueFilter: saved?.queueFilter && Object.hasOwn(queueFilters, saved.queueFilter) ? saved.queueFilter : defaultInboxQueue.queueFilter,
      queueOrder: saved?.queueOrder && Object.hasOwn(queueOrders, saved.queueOrder) ? saved.queueOrder : defaultInboxQueue.queueOrder,
      rules: [...new Map(rules.map((rule) => [rule.id, rule])).values()],
    };
  } catch { return { ...defaultInboxQueue, folder: '', automatic: false, paused: false, rules: [defaultInboxRule] }; }
}

export function saveInboxSettings(root: string, settings: InboxSettings) {
  localStorage.setItem(settingsKey(root), JSON.stringify(settings));
}
