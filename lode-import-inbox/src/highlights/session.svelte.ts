import { t } from '../translate.js';
import type { PluginProjectFile, PluginProjectFiles, ProjectHost, ProjectIndex } from '../../../shared/project-host';
import { fileName, parentPath, pollWatchedFolder, portableFolder } from '../../../shared/project-workflows';
import { highlightExportLimit, highlightsFolder, parseKOReader, readingDocumentId, readingNotes } from './koreader';

interface ObservedExport {
  stamp: string;
  settled?: boolean;
  done?: boolean;
  invalid?: boolean;
  error?: string;
}

const isJson = (name: string) => /\.json$/iu.test(name);
const key = (root: string) => 'lode.reading-highlight-sync.v2.' + JSON.stringify(root);
const legacyKey = (root: string) => 'lode.reading-highlight-sync.v1.' + JSON.stringify(root);
const preferencesKey = (root: string) => 'lode.reading-highlight-sync.preferences.v1.' + JSON.stringify(root);
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
export const scanIntervals = [6, 15, 30, 60] as const;
type ScanInterval = typeof scanIntervals[number];
const defaultScanInterval = scanIntervals[0];

export class ReadingHighlightSession {
  folder = $state('');
  destination = $state(highlightsFolder);
  paused = $state(false);
  scanInterval = $state<ScanInterval>(defaultScanInterval);
  filenamePrefix = $state('');
  suggestedFolder = 'Highlight Exports';
  scanning = $state(false);
  error = $state('');
  exports = $state(0);
  settling = $state(0);
  lastSync = $state.raw<{ booksUpdated: number; highlightsAdded: number; filesFailed: number }>();
  issues = $state.raw<{ path: string; error: string }[]>([]);
  recent = $state.raw<{ path: string; title: string; added: number }[]>([]);
  private observed = new Map<string, ObservedExport>();
  private job?: AbortController;
  private stopPolling?: () => void;
  private stopped = false;
  private index: ProjectIndex = { documents: [], indexing: true };

  constructor(readonly project: string, readonly files: PluginProjectFiles,
    readonly mergeNote: NonNullable<NonNullable<ProjectHost['notes']>['merge']>) {
    try {
      const saved = localStorage.getItem(key(project));
      const previous = localStorage.getItem(legacyKey(project)) ?? '';
      // Resume a legacy watch only if the feature was still installed.
      const resume = localStorage.getItem('lode.plugin.reading-highlight-sync.v1') === 'installed';
      this.folder = portableFolder(saved ?? (resume ? previous : ''));
      this.suggestedFolder = this.folder || portableFolder(previous) || this.suggestedFolder;
    }
    catch { /* Ignore unavailable or invalid settings. */ }
    try {
      const saved = JSON.parse(localStorage.getItem(preferencesKey(project)) ?? 'null');
      this.paused = saved?.paused === true;
      if (scanIntervals.includes(saved?.scanInterval)) this.scanInterval = saved.scanInterval;
      if (typeof saved?.filenamePrefix === 'string') this.filenamePrefix = saved.filenamePrefix.trim().slice(0, 145);
      if (typeof saved?.destination === 'string') this.destination = portableFolder(saved.destination, false);
    } catch { /* Use the default destination if the setting is unavailable. */ }
  }

  start() {
    if (this.active && !this.paused) this.stopPolling ??= pollWatchedFolder(() => this.scan(), this.scanInterval * 1000);
  }

  stop() {
    this.stopped = true;
    this.stopPolling?.();
    this.job?.abort();
  }

  private get active() { return !this.stopped; }

  setIndex(index: ProjectIndex) { this.index = index; }

  async watch(input: string) {
    const folder = portableFolder(input, false);
    if (!this.active) throw new Error(t('The watched project is no longer active.'));
    const actual = await this.files.ensureFolder(folder);
    this.configure(actual);
    await this.scan(true);
  }

  unwatch() { this.configure(''); }

  setPreferences(destination: string, paused: boolean, scanInterval = this.scanInterval, filenamePrefix = this.filenamePrefix) {
    if (!this.active) throw new Error(t('The watched project is no longer active.'));
    const next = portableFolder(destination, false);
    if (!scanIntervals.includes(scanInterval)) throw new Error(t('Choose a scan interval from the list.'));
    const prefix = filenamePrefix.trim();
    if (prefix.length > 145 || /[/\\]/u.test(prefix)) throw new Error(t('Enter a filename prefix of at most 145 characters, without slashes.'));
    localStorage.setItem(preferencesKey(this.project), JSON.stringify({ destination: next, paused, scanInterval, filenamePrefix: prefix }));
    if (next !== this.destination) this.observed.clear();
    if (prefix !== this.filenamePrefix) {
      this.observed.clear();
      this.exports = this.settling = 0;
      this.issues = [];
      this.lastSync = undefined;
      this.error = '';
    }
    this.destination = next;
    this.paused = paused;
    this.scanInterval = scanInterval;
    this.filenamePrefix = prefix;
    this.job?.abort();
    this.job = undefined;
    this.scanning = false;
    this.stopPolling?.();
    this.stopPolling = undefined;
    this.start();
  }

  private configure(folder: string) {
    if (!this.active) throw new Error(t('The watched project is no longer active.'));
    if (folder === this.folder) return;
    localStorage.setItem(key(this.project), folder);
    this.job?.abort();
    this.job = undefined;
    this.scanning = false;
    this.folder = folder;
    this.observed.clear();
    this.error = '';
    this.exports = this.settling = 0;
    this.lastSync = undefined;
    this.issues = [];
    this.recent = [];
  }

  async scan(retry = false) {
    if (!this.active || !this.folder || this.paused || this.job || this.index.indexing) return;
    const job = this.job = new AbortController();
    const { signal } = job;
    this.scanning = true;
    try {
      const prefix = this.filenamePrefix.normalize('NFC').toLowerCase();
      const files = (await this.files.list(this.folder, signal)).filter(({ path }) =>
        isJson(path) && fileName(path).normalize('NFC').toLowerCase().startsWith(prefix));
      signal.throwIfAborted();
      if (!this.active) return;
      this.error = '';
      const previous = this.observed;
      const next = new Map<string, ObservedExport>();
      for (const file of files) {
        const old = previous.get(file.path);
        next.set(file.path, old?.stamp === file.stamp ? { ...old, settled: true } : { stamp: file.stamp });
      }
      this.observed = next;
      this.exports = files.length;
      this.settling = files.length - [...next.values()].filter(({ settled }) => settled).length;
      let destinations: Map<string, string> | undefined;
      const additions = { books: new Set<string>(), highlights: 0 };
      let filesAttempted = 0;
      let filesFailed = 0;
      for (const file of files) {
        const entry = next.get(file.path)!;
        if (!this.active || signal.aborted) return;
        if (!entry.settled || (!retry && (entry.done || entry.invalid))) continue;
        filesAttempted++;
        try {
          destinations ??= this.existingDestinations();
          await this.syncExport(file, entry, destinations, additions, signal);
          signal.throwIfAborted();
          entry.done = true;
          entry.error = undefined;
        } catch (error) {
          if (signal.aborted) return;
          filesFailed++;
          entry.done = false;
          entry.error = message(error);
        }
      }
      if (this.active && !signal.aborted) {
        this.issues = [...next].flatMap(([path, { error }]) => error ? [{ path, error }] : []);
        if (filesAttempted) {
          this.lastSync = { booksUpdated: additions.books.size, highlightsAdded: additions.highlights, filesFailed };
        }
      }
    } catch (error) {
      if (this.active && !signal.aborted) this.error = t('Could not scan the export folder. {detail}', { detail: message(error) });
    } finally {
      if (this.job === job) {
        this.job = undefined;
        this.scanning = false;
      }
    }
  }

  private existingDestinations() {
    const destinations = new Map<string, string>();
    for (const { path, source } of this.index.documents) {
      const id = source && readingDocumentId(source);
      if (id && !destinations.has(id)) destinations.set(id, path);
    }
    return destinations;
  }

  private async syncExport(file: PluginProjectFile, entry: ObservedExport, destinations: Map<string, string>,
    additions: { books: Set<string>; highlights: number }, signal: AbortSignal) {
    if (file.size > highlightExportLimit) {
      entry.invalid = true;
      throw new Error(t('KOReader JSON exports must be no larger than 8 MiB.'));
    }
    const bytes = await this.files.read(file, highlightExportLimit, signal);
    let documents;
    try { documents = parseKOReader(bytes); }
    catch (error) { entry.invalid = true; throw error; }
    entry.invalid = false;
    for await (const { id, path, title, merge } of readingNotes(documents, signal, this.destination)) {
      signal.throwIfAborted();
      if (!this.active) return;
      let added = 0;
      let target = destinations.get(id);
      const existing = target;
      if (!target) {
        const folder = await this.files.ensureFolder(parentPath(path));
        signal.throwIfAborted();
        target = folder ? folder + '/' + fileName(path) : fileName(path);
      }
      const saved = await this.mergeNote(target, (previous) => {
        const result = merge(previous, existing);
        added = result.added;
        return result.markdown;
      }, signal);
      destinations.set(id, saved);
      if (added && this.active && !signal.aborted) {
        additions.books.add(id);
        additions.highlights += added;
        const prior = this.recent.find(({ path }) => path === saved);
        this.recent = [{ path: saved, title, added: added + (prior?.added ?? 0) }, ...this.recent.filter(({ path }) => path !== saved)].slice(0, 12);
      }
    }
  }
}
