import type { AiProvider } from './ai-connection';
import type { AiTurn, SelectedAiScope } from './ai-context';

type Endpoint = string | null;
type ModelAction = { kind: 'import' } | { kind: 'pull'; link: string };
type Ask = {
  provider: AiProvider;
  model: string;
  localEndpoint: Endpoint;
  customEndpoint: Endpoint;
  question: string;
  sources: readonly { label: string | null; markdown: string }[];
  history?: readonly AiTurn[];
};

export interface AiConnectionHost {
  key(provider: AiProvider, endpoint: Endpoint, action: 'status' | 'save' | 'remove', key?: string): Promise<boolean>;
  ask(ask: Ask, signal: AbortSignal): Promise<string>;
  listModels(provider: AiProvider, endpoint: Endpoint, signal: AbortSignal): Promise<string[]>;
  model(endpoint: string, action: ModelAction, signal: AbortSignal): Promise<string | null>;
}

export interface AiChatView {
  host: AiConnectionHost;
  initialScope: SelectedAiScope | 'auto';
  path: string;
  folder?: string;
  selection: string;
  notes: readonly string[];
  checkNote(path: string, signal: AbortSignal): Promise<void>;
  read(path: string, signal: AbortSignal): Promise<string>;
  search(term: string): readonly string[];
  active(): boolean;
  copy(text: string): Promise<void>;
  insert?: (text: string, replaceSelection?: boolean) => boolean;
  save(title: string, text: string): Promise<boolean>;
  openNote(path: string): Promise<void>;
}
