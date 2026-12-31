import type { AiHostProvider, AiModelOptions, AiModelPreferences } from './ai-connection';
import type { AiPassage, AiSource, AiTurn, SelectedAiScope } from './ai-context';
import type { McpWorkflow } from './mcp-workflows';

type Endpoint = string | null;
type ModelAction = { kind: 'import' } | { kind: 'pull'; link: string };
type Ask = AiModelPreferences & {
  provider: AiHostProvider;
  model: string;
  localEndpoint: Endpoint;
  customEndpoint: Endpoint;
  question: string;
  sources: readonly { label: string | null; markdown: string }[];
  history?: readonly AiTurn[];
};

export interface AiConnectionHost {
  readonly language?: string;
  mobile?: boolean;
  t?: (message: string, values?: Record<string, string>) => string;
  openMcp?: () => void;
  key(provider: AiHostProvider, endpoint: Endpoint, action: 'status' | 'save' | 'remove', key?: string): Promise<boolean>;
  ask(ask: Ask, signal: AbortSignal): Promise<string>;
  research?(query: string, token: string, signal: AbortSignal): Promise<unknown>;
  openResearch?(url: string): Promise<void>;
  listModels(provider: AiHostProvider, endpoint: Endpoint, signal: AbortSignal): Promise<string[]>;
  modelOptions?(provider: AiHostProvider, endpoint: Endpoint, model: string, signal: AbortSignal): Promise<AiModelOptions>;
  model(endpoint: string, action: ModelAction, signal: AbortSignal): Promise<string | null>;
}

export interface AiSearchView {
  host: AiConnectionHost;
  query: string;
  results: readonly { path: string; excerpt: string; open(): void }[];
}

export type McpRequest = { action: 'status' | 'stop' | 'testConnection' }
  | { action: 'start'; folder: string; allowDrafts: boolean; allowEdits?: boolean; allowAttachments?: boolean; semanticModel?: string; workflows?: readonly McpWorkflow[] }
  | { action: 'disconnect'; id: string }
  | { action: 'rememberClient' | 'revokeClient'; id: string }
  | { action: 'finishDraft'; id: string; saved: false };

type McpEdit = { oldText: string; newText: string; line: number; column: number };
type McpProposal = { id: string; client: string; path: string } & (
  { kind?: 'new'; markdown: string } |
  ({ kind: 'edit' } & McpEdit) |
  { kind: 'batch'; edits: (McpEdit & { path: string })[] } |
  { kind: 'daily'; date: string }
);

export interface McpStatus {
  sharing: {
    url: string;
    token: string;
    folder: string;
    clients: { id: string; name: string; ready?: boolean; remembered?: boolean }[];
    allowDrafts: boolean;
    allowEdits?: boolean;
    allowAttachments?: boolean;
    semanticModel?: string;
    drafts: McpProposal[];
  } | null;
  activity: { time: number; client: string; action: string; outcome: string; path: string | null }[];
  rememberedClients?: { id: string; name: string; folder: string; allowDrafts: boolean; allowEdits: boolean; allowAttachments?: boolean }[];
  attachmentSearchAvailable?: boolean;
  connectionTest?: string;
  clientToken?: string;
  undoBatchId?: string;
}

export interface McpView {
  name: string;
  folders(): readonly string[];
  send(request: McpRequest): Promise<McpStatus>;
  saveDraft(id: string): Promise<McpStatus>;
  applyEdit?(id: string): Promise<McpStatus>;
  copy(text: string): Promise<void>;
  applyBatch?(id: string, selected: number[]): Promise<McpStatus>;
  undoBatch?(id: string): Promise<McpStatus>;
  saveDaily?(id: string): Promise<McpStatus>;
}

export interface AiChatView {
  host: AiConnectionHost;
  initialScope: SelectedAiScope | 'auto';
  initialAction?: string;
  path: string;
  folder?: string;
  selection: string;
  selectionFrom?: number;
  notes: readonly string[];
  checkNote(path: string, signal: AbortSignal): Promise<void>;
  read(path: string, signal: AbortSignal): Promise<string>;
  search(term: string): readonly string[];
  searchAttachments?(term: string, signal: AbortSignal): Promise<readonly AiSource[]>;
  active(): boolean;
  copy(text: string): Promise<void>;
  insert?: (text: string, replaceSelection?: boolean) => boolean;
  reviewInEditor?: (text: string) => boolean;
  applyEdits?: (edits: readonly { path: string; expected: string; markdown: string }[]) => Promise<void>;
  actionFiles?: () => readonly { path: string; kind: 'note' | 'attachment' }[];
  prepareRelocation?: (kind: 'rename' | 'move', path: string, destination: string, signal: AbortSignal) =>
    Promise<{ to: string; apply(): Promise<void> }>;
  save(title: string, text: string): Promise<boolean>;
  openNote(path: string, passage?: AiPassage): Promise<void>;
}
