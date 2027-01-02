import { t } from './translate.js';
import type { PluginDocumentConversion, PluginPdfProgress, PluginProjectFile, PluginProjectFiles, ProjectHost, ProjectIndex } from '../../shared/project-host';
import { isSettledFileName, parentPath, pollWatchedFolder, portableFolder } from '../../shared/project-workflows';
import { fingerprintFile } from './fingerprint';
import { decodeInboxText, defaultInboxQueue, inboxDestination, inboxFileLimit, inboxTextLimit, inboxFormat, loadInboxSettings, matchingRule, outputPath, saveInboxSettings } from './model';
import type { InboxDraft, InboxFormat, InboxQueueSettings, InboxRule, InboxSettings } from './model';
import { importedInboxNote, inboxReceipt, inboxRecord, isInboxReceipt } from './receipt';
import { externalFileLimit, openExternalSource } from './external-source';
import type { SavedMounts } from './external-source';

type State = 'settling' | 'ready' | 'unmatched' | 'preparing' | 'review' | 'failed' | 'paused' | 'duplicate' | 'imported';
export interface InboxItem {
  file: PluginProjectFile;
  format: InboxFormat;
  state: State;
  rule?: InboxRule;
  receipt?: string;
  draft?: InboxDraft;
  error?: string;
  output?: string;
  duplicate?: string;
}

interface ImportHistory { stamp: string; receipt: string; state: 'imported' | 'duplicate' }
const historyKey = (root: string) => 'lode.import-inbox.receipts.v1.' + JSON.stringify(root);
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export class InboxSession {
  settings = $state.raw<InboxSettings>({ ...defaultInboxQueue, folder: '', automatic: false, paused: false, rules: [] });
  items = $state.raw<InboxItem[]>([]);
  scanning = $state(false);
  error = $state('');
  activePath = $state<string>();
  progress = $state.raw<PluginPdfProgress | 'image-ocr'>();
  busy = $state(false);
  batch = $state(false);
  private stopPolling?: () => void;
  private scanJob?: AbortController;
  private job?: AbortController;
  private history = new Map<string, ImportHistory>();
  private index: ProjectIndex = { documents: [], indexing: true };
  private receiptCorpus?: ProjectIndex['documents'];
  private receipts = new Map<string, string>();
  private stopped = false;
  private externalSource?: Awaited<ReturnType<typeof openExternalSource>>;

  constructor(readonly project: string, readonly files: PluginProjectFiles, readonly conversion: PluginDocumentConversion,
    readonly notes: NonNullable<ProjectHost['notes']>, readonly mounts?: SavedMounts) {
    this.settings = loadInboxSettings(project, conversion.ocrLanguages);
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(historyKey(project)) ?? '[]');
      if (Array.isArray(saved)) {
        for (const entry of saved.slice(0, 2000)) {
          if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1]?.stamp !== 'string') continue;
          const { stamp, state } = entry[1];
          const receipt: unknown = entry[1].receipt ?? entry[1].fingerprint;
          if (isInboxReceipt(receipt)) this.history.set(entry[0], { stamp, receipt, state: state === 'duplicate' ? 'duplicate' : 'imported' });
        }
      }
    } catch { /* Note receipts remain available if history storage is unavailable. */ }
  }

  start() {
    if (!this.settings.paused) this.stopPolling ??= pollWatchedFolder(() => this.scan());
  }

  stop() {
    this.stopped = true;
    this.stopPolling?.();
    this.scanJob?.abort();
    this.job?.abort();
    this.externalSource?.close();
  }

  get watchedFolder() {
    return this.settings.external?.name ?? this.settings.folder;
  }

  get projectFolder() {
    return this.settings.external ? '' : this.settings.folder;
  }

  private assertActive() {
    if (this.stopped) throw new Error(t('The import project is no longer active.'));
  }

  setIndex(index: ProjectIndex) { this.index = index; }

  private findReceipt(receipt: string) {
    const { documents } = this.index;
    if (this.receiptCorpus !== documents) {
      this.receiptCorpus = documents;
      this.receipts = new Map();
      for (const { path, source } of documents) {
        const key = !path.toLowerCase().startsWith(this.projectFolder.toLowerCase() + '/') &&
          inboxReceipt(source);
        if (key && !this.receipts.has(key)) this.receipts.set(key, path);
      }
    }
    return this.receipts.get(receipt);
  }

  private remember(item: InboxItem, receipt: string, state: ImportHistory['state']) {
    const key = this.historyPath(item.file.path);
    this.history.delete(key);
    this.history.set(key, { stamp: item.file.stamp, receipt, state });
    try { localStorage.setItem(historyKey(this.project), JSON.stringify([...this.history].slice(-2000).reverse())); }
    catch { /* The Markdown receipt is the source of truth. */ }
  }

  private historyPath(path: string) {
    const external = this.settings.external;
    return external ? external.id + '\0' + path : path;
  }

  async watch(folder: string) {
    this.assertActive();
    if (this.busy || this.activePath || this.batch) throw new Error(t('Finish or cancel the current import first.'));
    const valid = portableFolder(folder, false);
    for (const rule of this.settings.rules) inboxDestination(rule.destination, valid);
    this.busy = true;
    try {
      const actual = await this.files.ensureFolder(valid);
      this.assertActive();
      if (actual !== this.settings.folder || this.settings.external) {
        this.changeSource({ ...this.settings, folder: actual, external: undefined });
      }
    } finally { this.busy = false; }
    await this.scan();
  }

  async watchExternal() {
    this.assertActive();
    if (this.busy || this.activePath || this.batch) throw new Error(t('Finish or cancel the current import first.'));
    if (!this.mounts) throw new Error(t('External folders require a compatible desktop build of Lode.'));
    this.busy = true;
    try {
      const external = await this.mounts.request('read', { outsideProject: true });
      this.assertActive();
      if (!external) return;
      if (external.id !== this.settings.external?.id) this.changeSource({ ...this.settings, external });
    } finally { this.busy = false; }
    await this.scan();
  }

  stopExternal() {
    this.assertActive();
    if (this.busy || this.activePath || this.batch) throw new Error(t('Finish or cancel the current import first.'));
    this.changeSource({ ...this.settings, folder: '', external: undefined });
  }

  private changeSource(settings: InboxSettings) {
    this.configure(settings);
    this.receiptCorpus = undefined;
    this.scanJob?.abort();
    this.scanJob = undefined;
    this.externalSource?.close();
    this.externalSource = undefined;
    this.scanning = false;
    this.error = '';
    this.items = [];
  }

  setPaused(paused: boolean) {
    this.assertActive();
    if (this.busy || this.activePath || this.batch) throw new Error(t('Finish or cancel the current import first.'));
    if (paused === this.settings.paused) return;
    this.configure({ ...this.settings, paused });
    if (!paused) return this.start();
    this.stopPolling?.();
    this.stopPolling = undefined;
    this.scanJob?.abort();
  }

  setRules(rules: InboxRule[], automatic = this.settings.automatic) {
    this.assertActive();
    for (const rule of rules) {
      if (!rule.name.trim()) throw new Error(t('Every rule needs a name.'));
      inboxDestination(rule.destination, this.projectFolder);
    }
    this.configure({ ...this.settings, rules, automatic });
    this.items = this.items.map((item) => item.state === 'ready' || item.state === 'unmatched' || item.state === 'settling'
      ? this.pending(item.file, item.format, item.state === 'settling') : item);
    if (automatic && !this.settings.paused) void this.preparePending();
  }

  setQueuePreferences(preferences: InboxQueueSettings) {
    this.assertActive();
    this.configure({ ...this.settings, ...preferences });
  }

  private configure(settings: InboxSettings) {
    saveInboxSettings(this.project, settings);
    this.settings = settings;
  }

  private pending(file: PluginProjectFile, format: InboxFormat, settling: boolean): InboxItem {
    const rule = matchingRule(file.path, format, this.settings.rules);
    return { file, format, rule, state: settling ? 'settling' : rule ? 'ready' : 'unmatched' };
  }

  async scan() {
    if (this.scanning || !this.watchedFolder || this.stopped) return;
    const job = new AbortController();
    this.scanJob = job;
    this.scanning = true;
    const folder = this.settings.folder;
    const external = this.settings.external;
    try {
      if (external && !this.externalSource) {
        if (!this.mounts) throw new Error(t('External folders require a compatible desktop build of Lode.'));
        const source = await openExternalSource(this.mounts, external.id, job.signal);
        if (job.signal.aborted) {
          source.close();
          return;
        }
        this.externalSource = source;
      }
      const files = await (this.externalSource ?? this.files).list(folder, job.signal);
      if (job.signal.aborted || this.stopped) return;
      const previous = new Map(this.items.map((item) => [item.file.path, item]));
      const stamps = new Map(files.map(({ path, stamp }) => [path, stamp]));
      this.items = files.flatMap((file) => {
        const format = isSettledFileName(file.path) && inboxFormat(file.path);
        if (!format) return [];
        const old = previous.get(file.path);
        if (old?.file.stamp === file.stamp && old.state !== 'settling') {
          if (old.output && old.receipt && !this.index.indexing) {
            const output = this.findReceipt(old.receipt);
            if (!output) return [this.pending(file, format, false)];
            if (output !== old.output) return [{ ...old, output }];
          }
          if (old.duplicate && (!stamps.has(old.duplicate) || previous.get(old.duplicate)?.file.stamp !== stamps.get(old.duplicate))) {
            return [this.pending(file, format, false)];
          }
          return [old];
        }
        const history = this.history.get(this.historyPath(file.path));
        if (history?.stamp === file.stamp) {
          const output = this.findReceipt(history.receipt);
          if (output) return [{ file, format, output, receipt: history.receipt, state: history.state }];
        }
        return [this.pending(file, format, old?.file.stamp !== file.stamp)];
      });
      if (this.activePath && !this.items.some((item) => item.file.path === this.activePath && item.state === 'preparing')) this.job?.abort();
      this.error = '';
    } catch (error) {
      if (!job.signal.aborted) this.error = external
        ? t('Could not scan the inbox. {detail} Choose the external folder again if access has ended.', { detail: message(error) })
        : t('Could not scan the inbox. {detail}', { detail: message(error) });
    } finally {
      if (this.scanJob === job) {
        this.scanJob = undefined;
        this.scanning = false;
        if (this.settings.automatic && !this.settings.paused && !this.error) void this.preparePending();
      }
    }
  }

  private put(previous: PluginProjectFile, changes: Partial<InboxItem>) {
    this.items = this.items.map((item) => item.file.path === previous.path && item.file.stamp === previous.stamp ? { ...item, ...changes } : item);
  }

  async prepare(item: InboxItem, rule = item.rule) {
    if (this.stopped || this.activePath || this.busy || !rule || item.state === 'settling' || !this.items.includes(item)) return;
    const job = new AbortController();
    const signal = job.signal;
    this.job = job;
    this.activePath = item.file.path;
    this.put(item.file, { state: 'preparing', rule, error: undefined, output: undefined, duplicate: undefined });
    try {
      const file = item.file;
      this.assertActive();
      inboxDestination(rule.destination, this.projectFolder);
      const external = this.settings.external;
      const fileLimit = external ? externalFileLimit : inboxFileLimit;
      if (file.size > fileLimit) throw new Error(external ? t('Choose an external file no larger than 16 MiB.') : t('Choose a file no larger than 100 MiB.'));
      if (item.format !== 'pdf' && item.format !== 'image' && file.size > inboxTextLimit) throw new Error(t('Choose a text, HTML, Markdown, or table file no larger than 8 MiB.'));
      const bytes = await (this.externalSource ?? this.files).read(file, item.format === 'pdf' || item.format === 'image' ? fileLimit : inboxTextLimit, signal);
      signal.throwIfAborted();
      let offset = 0;
      const record = item.format === 'markdown' ? inboxRecord(decodeInboxText(bytes)) : undefined;
      const receipt = record ?? await fingerprintFile(bytes.length, async (buffer) => {
        const chunk = bytes.subarray(offset, offset + buffer.length);
        buffer.set(chunk);
        offset += chunk.length;
        return chunk.length || null;
      }, signal);
      const output = this.findReceipt(receipt);
      if (output) {
        this.remember(item, receipt, 'duplicate');
        this.put(file, { receipt, output, state: 'duplicate' });
        return;
      }
      const duplicate = this.items.find((candidate) =>
        candidate.file.path !== file.path && candidate.receipt === receipt && candidate.state === 'review');
      if (duplicate) {
        this.put(file, { receipt, duplicate: duplicate.file.path, state: 'duplicate' });
        return;
      }
      if (external && item.format === 'image' && rule.ocr === 'off') {
        throw new Error(t('Choose a rule with OCR to import an external image.'));
      }
      const { prepareInboxDraft } = await import('./convert');
      const draft = await prepareInboxDraft(file, item.format, bytes, rule, this.conversion, signal, (progress) => {
        if (this.job === job) this.progress = progress;
      });
      signal.throwIfAborted();
      if (external) draft.linkOriginal = false;
      this.put(file, { receipt, draft, state: 'review' });
    } catch (error) {
      this.put(item.file, signal.aborted ? { state: 'paused' } : { state: 'failed', error: message(error) });
    } finally {
      if (this.job === job) {
        this.job = undefined;
        this.activePath = undefined;
        this.progress = undefined;
      }
    }
  }

  async preparePending() {
    if (this.batch || this.activePath || this.busy) return;
    this.batch = true;
    try {
      while (!this.stopped && this.batch) {
        if (this.items.reduce((bytes, item) => bytes + (item.state === 'review' ? item.draft?.markdown.length ?? 0 : 0), 0) >= 32 * 1024 * 1024) return;
        const item = this.items.find((item) => item.state === 'ready' && item.rule);
        if (!item) return;
        await this.prepare(item);
      }
    } finally { this.batch = false; }
  }

  cancel() {
    this.batch = false;
    this.job?.abort();
  }

  review(item: InboxItem, changes: Partial<InboxDraft>) {
    const current = this.items.find(({ file }) => file.path === item.file.path && file.stamp === item.file.stamp);
    if (current?.draft) this.put(item.file, { draft: { ...current.draft, ...changes } });
  }

  async stage(files: readonly File[]) {
    this.assertActive();
    if (!this.projectFolder) throw new Error(t('Set a watched project folder before adding files.'));
    if (this.busy || this.activePath) throw new Error(t('Finish the current import before adding files.'));
    const accepted = files.filter((file) => inboxFormat(file.name) && file.size <= inboxFileLimit);
    if (!accepted.length) throw new Error(t('Choose a supported file no larger than 100 MiB.'));
    this.busy = true;
    let added = 0;
    try {
      for (const file of accepted) {
        this.assertActive();
        await this.files.importFile(this.projectFolder, file);
        added++;
      }
    } catch (error) {
      throw new Error(t('Added {count} before a file could not be staged. {detail}', { count: added, detail: message(error) }));
    } finally {
      this.busy = false;
      await this.scan();
    }
    return { added, skipped: files.length - accepted.length };
  }

  async commit(item: InboxItem) {
    this.assertActive();
    if (this.busy || this.activePath || item.state !== 'review' || !item.draft || !item.receipt || !this.items.includes(item)) return;
    if (this.index.indexing) throw new Error(t('Wait for project indexing to finish before importing this file.'));
    this.busy = true;
    try {
      const receipt = item.receipt;
      const requested = outputPath(item.draft.title, item.draft.destination, this.projectFolder);
      const folder = await this.files.ensureFolder(parentPath(requested));
      if ((await (this.externalSource ?? this.files).stat(item.file.path)).stamp !== item.file.stamp) {
        throw new Error(t('The source file changed. Scan again and review the new version.'));
      }
      this.assertActive();
      if (this.index.indexing) throw new Error(t('Wait for project indexing to finish before importing this file.'));
      const output = this.findReceipt(receipt);
      if (output) {
        this.put(item.file, { output, draft: undefined, state: 'duplicate' });
        this.remember(item, receipt, 'duplicate');
        return;
      }
      const path = outputPath(item.draft.title, folder, this.projectFolder);
      const markdown = importedInboxNote(item.draft, path, item.file.path, item.format, receipt);
      const created = await this.notes.create(path, markdown);
      this.put(item.file, { output: created.path, draft: undefined, state: 'imported' });
      this.remember(item, receipt, 'imported');
      this.items = this.items.map((other) => {
        if (other.file.path === item.file.path || other.receipt !== receipt) return other;
        this.remember(other, receipt, 'duplicate');
        return { ...other, output: created.path, draft: undefined, duplicate: undefined, state: 'duplicate' };
      });
    } finally { this.busy = false; }
  }
}
