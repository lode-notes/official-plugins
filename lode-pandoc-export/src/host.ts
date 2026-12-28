export interface DocumentSource {
  title: string;
  name: string;
  markdown: string;
  header?: { text: string; end: number };
  render(layout: 'note' | 'slides', addTitle: boolean): Promise<string>;
}

type ActionContext = { kind: string | null; path: string | null };

export interface PandocFormat {
  writer: string;
  label: string;
  extension: string;
  templateExtension?: string;
  tableOfContents?: boolean;
}

export interface PandocInfo {
  version: string;
  formats: PandocFormat[];
  ebookConversion?: boolean;
  ebookReaders?: ('epub' | 'fb2')[];
}

export interface PandocOptions {
  reference: boolean;
  template: boolean;
  tableOfContents: boolean;
  citations: boolean;
}

export interface DocumentHost {
  source(path: string): Promise<DocumentSource>;
  textStyleRanges(markdown: string): {
    source: string;
    ranges: readonly { from: number; to: number; appearance: string;
      attributes: { smallCaps?: boolean; underline?: boolean; bold?: boolean; italic?: boolean; script?: 'sup' | 'sub'; fontSize?: number };
      link?: { from: number; to: number } }[];
  };
  openLink(url: string): Promise<void>;
  native(action: object): Promise<unknown>;
  registerPanel(mount: (root: HTMLElement, context: { path: string; signal: AbortSignal }) => () => void): () => void;
  notify(status: string): void;
}

export type PandocSettings = Readonly<Partial<Record<string, string | boolean>>>;

export interface PandocApi {
  signal: AbortSignal;
  readonly settings?: PandocSettings;
  onSettingsChange?(listener: (settings: PandocSettings) => void): () => void;
  documentExport: DocumentHost;
  commands: {
    register(id: string, command: { title: string; keywords: string;
      available(context: ActionContext): boolean | null;
      run(context: ActionContext): Promise<void> }): () => void;
    invalidate(): void;
  };
  dialogs: { open(modal: { title: string; mount(root: HTMLElement): () => void }): Promise<unknown> };
}
