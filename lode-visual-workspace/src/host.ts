import type { SceneEdge, SceneNode } from './scene';

type Stop = () => void;
type IndexedGraphNode = { id: string; label: string } & ({ kind: 'note' | 'attachment'; path: string } | { kind: 'tag'; tag: string });
export type GraphNode = IndexedGraphNode | { id: string; label: string; kind: 'unresolved'; target: string };
export interface ProjectGraph {
  nodes: ReadonlyMap<string, GraphNode>;
  neighbors: ReadonlyMap<string, ReadonlySet<string>>;
  edges: readonly SceneEdge[];
}
export interface GraphColorContribution { id: string; color(node: IndexedGraphNode, center?: string): string | null }
export interface GraphLayoutContribution {
  id: string;
  title: string;
  layout(input: { center?: string; nodes: readonly (IndexedGraphNode & SceneNode)[];
    edges: readonly { from: string; to: string; directed: boolean }[] }): readonly { id: string; x: number; y: number }[];
}
export interface GraphIndex {
  indexing: boolean;
  busy: boolean;
  missed: number;
  build(signal: AbortSignal, includeUnresolved?: boolean): Promise<ProjectGraph>;
}
export type SearchMatches = (query: string, signal: AbortSignal) => Promise<readonly string[]>;
export type GraphAppearance = { colors: readonly GraphColorContribution[]; layouts: readonly GraphLayoutContribution[]; hardwareAcceleration: boolean };
export type GraphBookmark = { path?: string; view?: string };
export type NoteField = { name: string; value?: { type: string; input: string } | null };
export type CanvasNode = SceneNode & { type: 'text' | 'file' | 'link' | 'group'; text: string; color?: string; subpath?: string };
type Link = { target: string; wiki: boolean; from?: string };

export interface ProjectFile { path: string; size: number; stamp: string; modified?: number }
export interface ProjectFiles {
  stat(path: string): Promise<ProjectFile>;
  read(file: ProjectFile, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>>;
  importFile(folder: string, file: File): Promise<string>;
  replace?(file: ProjectFile, content: Blob, signal?: AbortSignal): Promise<ProjectFile>;
}

export interface CanvasMountContext {
  path: string;
  signal: AbortSignal;
  embedded: boolean;
  open(path: string, subpath?: string): void;
  navigate(link: Link): void;
  copy?(text: string): void;
  onLayout?(): void;
}

export interface VisualWorkspaceHost {
  t?(message: string, values?: Record<string, string | number>): string;
  supportsUnresolvedLinks?: boolean;
  onNoteLink?(listener: (from: string, to: string) => void): Stop;
  watchGraph(listener: (snapshot: GraphIndex) => void): Stop;
  watchAppearance(listener: (appearance: GraphAppearance) => void): Stop;
  watchSearch(listener: (search: SearchMatches | undefined) => void): Stop;
  watchNotes(listener: (paths: string[]) => void): Stop;
  watchCanvas(listener: (snapshot: { files: readonly string[]; revision: number }) => void): Stop;
  validateSearch(query: string): boolean;
  properties(path: string, signal: AbortSignal): Promise<NoteField[] | undefined>;
  readCanvas(path: string, signal: AbortSignal): Promise<{ nodes: CanvasNode[]; edges: SceneEdge[]; skipped: number }>;
  canvasImage(path: string, signal: AbortSignal): Promise<Blob>;
  canvasMedia?(path: string, signal: AbortSignal): Promise<string | undefined>;
  mediaKind?(path: string): 'audio' | 'video' | undefined;
  watchCanvasNote?(path: string, signal: AbortSignal, listener: (source: string | undefined) => void): Stop;
  canvasNote?(source: string, subpath: string): { html: string; markdown: string; replace(value: string): string } | undefined;
  canvasTargets?(source: string): { headings: Target[]; blocks: Target[] };
  updateCanvasNote?(path: string, expected: string, markdown: string): Promise<void>;
  t?(message: string, values?: Record<string, string | number>): string;
  saveCanvas(path: string): Promise<void>;
  saveCanvasPng?(path: string, png: Blob, signal: AbortSignal): Promise<boolean>;
  refresh(): Promise<void>;
  openFile(path: string): Promise<boolean>;
  openTag(tag: string): void;
  bookmarkGraph?(graph: GraphBookmark): void;
  registerGraphBookmarkViewer?(open: (graph: GraphBookmark) => Promise<void>): Stop;
  canvasEmbedLink(path: string): string;
  fileName(path: string): string;
  imageType(path: string): string | undefined;
  isMarkdown(path: string): boolean;
  noteTitle(path: string): string;
  parentPath(path: string): string;
  renderMarkdown(markdown: string): string;
  safeRelative(path: string): boolean;
  registerCanvas(mount: (root: HTMLElement, context: CanvasMountContext) => Stop): Stop;
  openDialog(dialog: { title: string; mount(root: HTMLElement, context: { close(): void }): Stop }): Promise<unknown>;
}

type Target = { label: string; value: string };

export type PaneSnapshot = {
  focusedPane: number;
  paneIds?: readonly string[];
  panes: readonly { active: string | null; tabs: readonly { path: string }[] }[];
};
type ViewHandle = { path: string; focus(): Promise<boolean> };
export interface GraphPaneWorkspace {
  getPanes(): PaneSnapshot;
  onPaneChange(listener: (state: PaneSnapshot) => void): Stop;
  registerViewType(id: string, view: { title: string; create(view: ViewHandle): {
    mount(root: HTMLElement): Stop; onClose(): void;
  } }): Stop;
  createView(id: string, options: { pane: number }): Promise<ViewHandle | null>;
  splitPane?(pane: number, direction: 'horizontal'): Promise<number | null>;
  focusPane?(pane: number): Promise<boolean>;
  openFile?(path: string, pane: number, options: { preserveFocus: boolean }): Promise<boolean>;
  registerTabBadge?(paneId: string, path: string, badge: { text: string; tooltip: string; tone: 'accent' }): Stop;
}

export interface VisualWorkspaceApi {
  project: string;
  projectFiles?: ProjectFiles;
  visualWorkspace: VisualWorkspaceHost;
  workspace?: GraphPaneWorkspace;
  menus?: { register(id: string, surface: 'tab', items: (context: { pane: number; path: string | null; viewPath?: string }) =>
    readonly { label: string; run(): void }[]): Stop };
  commands: { register(id: string, command: {
    title: string; keywords: string;
    available?(context: { kind: string | null; path: string | null }): true | null;
    run(context: { path: string | null; pane: number }): Promise<void>;
  }): Stop };
  settingsPages: { register(id: string, page: { title: string; mount(root: HTMLElement): Stop }): Stop };
}
