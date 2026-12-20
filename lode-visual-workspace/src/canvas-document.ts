import type { ProjectFile, ProjectFiles } from './host.ts';

export const canvasLimit = 8 * 1024 * 1024;
export const cardLimit = 2_000;
export const connectionLimit = 5_000;
const coordinateLimit = 10_000_000;
export const sides = ['top', 'right', 'bottom', 'left'] as const;
export type Side = typeof sides[number];
export const cardKinds = ['text', 'file', 'link', 'group'] as const;
export type CardKind = typeof cardKinds[number];
type RecordValue = Record<string, unknown>;
export type Card = RecordValue & { id: string; type: CardKind; x: number; y: number; width: number; height: number };
export type Connection = RecordValue & { id: string; fromNode: string; toNode: string };
export type CanvasScene = { cards: Card[]; connections: Connection[] };
type CanvasDocument = {
  content: RecordValue;
  cards: unknown[];
  connections: unknown[];
  originals: CanvasScene;
  bom: string;
  indent: string;
  newline: string;
  trailing: string;
};

export const colorPresets: Record<string, string> = {
  '1': '#fa5252', '2': '#ff922b', '3': '#fcc419', '4': '#51cf66', '5': '#22b8cf', '6': '#845ef7',
};

export function canvasColor(value: unknown) {
  if (typeof value !== 'string') return;
  if (/^[1-6]$/u.test(value)) return colorPresets[value];
  if (/^#[0-9a-f]{6}$/iu.test(value)) return value;
}

export function field(value: unknown) { return typeof value === 'string' ? value : ''; }
export function side(value: unknown): Side | undefined { return sides.find((item) => item === value); }
export function webUrl(value: string) {
  if (!/^https?:\/\//iu.test(value)) return false;
  try { return Boolean(new URL(value).hostname); }
  catch { return false; }
}

function isRecord(value: unknown): value is RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function uniqueRecords(items: unknown[]) {
  const ids = new Set<string>();
  const repeated = new Set<string>();
  const records = items.filter((item): item is RecordValue & { id: string } => {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) return false;
    if (ids.has(item.id)) repeated.add(item.id);
    ids.add(item.id);
    return true;
  });
  return records.filter(({ id }) => !repeated.has(id));
}

function withinBounds(value: unknown): value is number {
  return typeof value === 'number' && Math.abs(value) <= coordinateLimit;
}

export function readCanvasDocument(source: string): CanvasDocument {
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const json = source.slice(bom.length);
  let content: unknown;
  try { content = JSON.parse(json); }
  catch { throw new Error('This .canvas file does not contain valid JSON.'); }
  if (!isRecord(content) || ('nodes' in content && !Array.isArray(content.nodes)) ||
      ('edges' in content && !Array.isArray(content.edges))) {
    throw new Error('Canvas nodes and edges must be arrays.');
  }
  const cards = (content.nodes ?? []) as unknown[];
  const connections = (content.edges ?? []) as unknown[];
  if (cards.length > cardLimit || connections.length > connectionLimit) {
    throw new Error(`A canvas can have up to ${cardLimit.toLocaleString()} cards and ${connectionLimit.toLocaleString()} connections.`);
  }
  const editable = uniqueRecords(cards).filter((entry): entry is Card =>
    cardKinds.some((kind) => kind === entry.type) && withinBounds(entry.x) && withinBounds(entry.y) &&
    withinBounds(entry.width) && entry.width > 0 && withinBounds(entry.height) && entry.height > 0);
  const ids = new Set(editable.map(({ id }) => id));
  return { content, cards, connections, originals: { cards: editable, connections: uniqueRecords(connections)
    .filter((entry): entry is Connection => typeof entry.fromNode === 'string' && ids.has(entry.fromNode) &&
      typeof entry.toNode === 'string' && ids.has(entry.toNode)) }, bom,
    indent: /\n([\t ]+)"/u.exec(json)?.[1] ?? (json.includes('\n') ? '  ' : ''),
    newline: json.includes('\r\n') ? '\r\n' : '\n', trailing: /[\t \r\n]*$/u.exec(json)?.[0] ?? '',
  };
}

function mergeRecords<T extends { id: string }>(original: unknown[], editable: T[], next: T[],
  keep: (entry: unknown) => boolean = () => true) {
  const editableRecords = new Set<unknown>(editable);
  const remaining = new Map(next.map((entry) => [entry.id, entry]));
  const result: unknown[] = [];
  for (const entry of original) {
    if (editableRecords.has(entry)) {
      const { id } = entry as T;
      const replacement = remaining.get(id);
      if (replacement) result.push(replacement);
      remaining.delete(id);
    } else if (keep(entry)) result.push(entry);
  }
  return [...result, ...remaining.values()];
}

export function writeCanvasDocument(document: CanvasDocument, scene: CanvasScene) {
  const present = new Set(scene.cards.map(({ id }) => id));
  const removed = new Set(document.originals.cards.map(({ id }) => id).filter((id) => !present.has(id)));
  const nodes = mergeRecords(document.cards, document.originals.cards, scene.cards);
  const edges = mergeRecords(document.connections, document.originals.connections, scene.connections,
    (entry) => !isRecord(entry) || ![entry.fromNode, entry.toNode].some((id) => typeof id === 'string' && removed.has(id)));
  if (nodes.length > cardLimit || edges.length > connectionLimit) throw new Error('This canvas has reached its card or connection limit.');
  const content = { ...document.content };
  if (nodes.length || 'nodes' in content) content.nodes = nodes;
  if (edges.length || 'edges' in content) content.edges = edges;
  return document.bom + JSON.stringify(content, null, document.indent).replaceAll('\n', document.newline) + document.trailing;
}

export function cardGeometry(card: Card, x: number, y: number, width = card.width, height = card.height): Card {
  const limit = (value: number, minimum: number) => Math.max(minimum, Math.min(coordinateLimit, Math.round(value)));
  x = x === card.x ? x : limit(x, -coordinateLimit);
  y = y === card.y ? y : limit(y, -coordinateLimit);
  width = width === card.width ? width : limit(width, 1);
  height = height === card.height ? height : limit(height, 1);
  return x === card.x && y === card.y && width === card.width && height === card.height ? card : { ...card, x, y, width, height };
}

export function duplicateCards(cards: Card[]): Card[] {
  // Move the whole selection together, including when a card is at the coordinate limit.
  const offset = (axis: 'x' | 'y') => {
    const positions = cards.map((card) => card[axis]);
    return Math.min(24, coordinateLimit - Math.max(...positions)) ||
      Math.max(-24, -coordinateLimit - Math.min(...positions));
  };
  const x = offset('x');
  const y = offset('y');
  return cards.map((card) => ({ ...card, id: crypto.randomUUID(), x: card.x + x, y: card.y + y }));
}

export type CanvasDraft = {
  file: ProjectFile;
  document: CanvasDocument;
  scene: CanvasScene;
  saved: CanvasScene;
  pending?: Promise<void>;
};

export async function openCanvasDraft(files: ProjectFiles, path: string, signal: AbortSignal): Promise<CanvasDraft> {
  const file = await files.stat(path);
  const bytes = await files.read(file, canvasLimit, signal);
  const document = readCanvasDocument(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  return { file, document, scene: document.originals, saved: document.originals };
}

export function saveCanvasDraft(files: ProjectFiles, draft: CanvasDraft): Promise<void> {
  if (draft.pending) return draft.pending;
  const replace = files.replace;
  if (!replace) return Promise.reject(new Error('Update Lode to save changes to Canvas files.'));
  draft.pending = (async () => {
    while (draft.scene !== draft.saved) {
      const scene = draft.scene;
      const blob = new Blob([writeCanvasDocument(draft.document, scene)], { type: 'application/json' });
      if (blob.size > canvasLimit) throw new Error('A Canvas file can be up to 8 MiB.');
      draft.file = await replace(draft.file, blob);
      draft.saved = scene;
    }
  })().finally(() => { draft.pending = undefined; });
  return draft.pending;
}
