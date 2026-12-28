export interface PublishHost {
  projectName: string;
  flush(): Promise<void>;
  inspect(markdown: string): { invalid: boolean; properties: { name: string; data: unknown }[]; aliases: string[] };
  textStyle(value: string): string;
  render(markdown: string): string;
  expand(root: HTMLElement, path: string, read: (path: string) => string | undefined, signal: AbortSignal): Promise<void>;
  resolve(from: string, link: { target: string; wiki: boolean; tag?: true }): string | undefined;
  attachmentImage(placeholder: HTMLElement, path: string, url: string): HTMLImageElement;
  escape(value: string): string;
  externalUrl(target: string): boolean;
  fileName(path: string): string;
  headingId(text: string): string;
  isMarkdown(path: string): boolean;
  linkFragment(target: string): string;
  noteTitle(path: string): string;
  parentPath(path: string): string;
  saveArchive(name: string, files: [string, string][], attachments: [string, string][]): Promise<string | null>;
  livePreview?: {
    replace(snapshot: ArrayBuffer): Promise<void>;
    open(): Promise<void>;
    stop(): Promise<void>;
    notify(message: string): void;
  };
}

interface ProjectFile {
  path: string;
  size: number;
  stamp: string;
}

export interface ProjectPublishApi {
  project: string;
  readonly settings?: {
    'include-images'?: boolean;
    'include-backlinks'?: boolean;
    'include-review-banners'?: boolean;
    'automatic-glossary-links'?: boolean;
    'expand-submenus'?: boolean;
    'default-language'?: string;
    'show-language-switcher'?: boolean;
  };
  platform: 'desktop' | 'mobile';
  signal: AbortSignal;
  projectPublish: PublishHost;
  projectFiles: {
    stat(path: string): Promise<ProjectFile>;
    read(file: ProjectFile, maxBytes: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>>;
  };
  notes: { watchIndex(listener: (index: NoteIndex) => void): () => void };
  commands: { register(id: string, command: {
    title: string; keywords: string;
    available?(context: { kind: string | null; path: string | null }): boolean | null;
    run(context: { kind: string | null; path: string | null }): Promise<void>;
  }): () => void };
  dialogs: { open(modal: { title: string; mount(root: HTMLElement, context: { close(): void }): () => void }): Promise<unknown> };
  settingsPages: { register(id: string, page: { title: string; mount(root: HTMLElement): () => void }): () => void };
}

export interface NoteIndex {
  notes: readonly { path: string }[];
  documents: readonly { path: string; source: string }[];
}
