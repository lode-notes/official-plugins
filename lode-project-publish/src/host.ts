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
}

interface ProjectFile {
  path: string;
  size: number;
  stamp: string;
}

export interface ProjectPublishApi {
  project: string;
  platform: 'desktop' | 'mobile';
  projectPublish: PublishHost;
  projectFiles: {
    stat(path: string): Promise<ProjectFile>;
    read(file: ProjectFile, maxBytes: number, signal: AbortSignal): Promise<Uint8Array>;
  };
  notes: { watchIndex(listener: (index: { notes: readonly { path: string }[] }) => void): () => void };
  commands: { register(id: string, command: {
    title: string; keywords: string;
    available?(context: { kind: string | null; path: string | null }): boolean | null;
    run(context: { kind: string | null; path: string | null }): Promise<void>;
  }): () => void };
  dialogs: { open(modal: { title: string; mount(root: HTMLElement): () => void }): Promise<unknown> };
  settingsPages: { register(id: string, page: { title: string; mount(root: HTMLElement): () => void }): () => void };
}
