export interface PluginProjectFile {
  path: string;
  size: number;
  stamp: string;
  modified?: number;
}

export interface PluginProjectFiles {
  /** List regular files directly inside an existing project folder. Requires attachments:read. */
  list(folder: string, signal?: AbortSignal): Promise<readonly PluginProjectFile[]>;
  stat(path: string): Promise<PluginProjectFile>;
  /** Read an unchanged file, with a caller-supplied limit of at most 100 MiB. */
  read(file: PluginProjectFile, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>>;
  /** Create missing project folders and return their actual spelling. Requires folders:write. */
  ensureFolder(folder: string): Promise<string>;
  /** Import a file, choosing an unused filename. Markdown additionally requires vault:write. */
  importFile(folder: string, file: File): Promise<string>;
}

export type PluginPdfProgress =
  | { phase: 'read'; loaded: number; total: number }
  | { phase: 'setup' | 'open' }
  | { phase: 'extract'; completed: number; total: number }
  | { phase: 'ocr-setup' | 'ocr'; page: number; total: number };

export interface PluginDocumentConversion {
  readonly ocrLanguages: Readonly<Record<string, string>>;
  pdf(file: File, options: { ocr: 'off' | 'auto' | 'always'; language: string }, signal: AbortSignal,
    progress: (value: PluginPdfProgress) => void): Promise<{
      text: string; ocrPages: number; pagesWithoutText: number; metadata?: Record<string, string | number>;
    }>;
  image(bytes: Uint8Array<ArrayBuffer>, language: string, signal: AbortSignal): Promise<{ text: string; width: number; height: number }>;
  html(html: string): Promise<string>;
  table(text: string): string | undefined;
}


type Cleanup = () => void;
export interface ProjectIndex {
  documents: readonly { path: string; source: string }[];
  indexing: boolean;
}
export interface ProjectHost {
  platform: 'desktop' | 'mobile';
  signal: AbortSignal;
  project: string;
  conversion?: PluginDocumentConversion;
  projectFiles?: PluginProjectFiles;
  notes?: {
    watchIndex(listener: (snapshot: ProjectIndex) => void): Cleanup;
    create(path: string, markdown: string): Promise<{ path: string }>;
    merge?(path: string, transform: (previous?: string) => string, signal?: AbortSignal): Promise<string>;
    open?(path: string): Promise<boolean>;
  };
  commands: { register(id: string, command: { title: string; keywords: string; run(): Promise<void> }): Cleanup };
  dialogs: { open(modal: { title: string; mount(root: HTMLElement, context: { close(): void }): Cleanup }): Promise<unknown> };
  settingsPages: { register(id: string, page: { title: string; mount(root: HTMLElement): Cleanup }): Cleanup };
}
