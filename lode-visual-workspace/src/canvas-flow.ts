import { MarkerType, type Edge, type Node } from '@xyflow/svelte';
import { canvasColor, field, side, type CanvasScene, type Card, type Connection, type Side } from './canvas-document';

export type FlowCard = Node<{ card: Card }, 'canvas-card'>;
export type FlowConnection = Edge<{ connection: Connection }>;

export const flowId = (id: string) => id.replace(/[^a-z0-9-]/giu, (character) => `_${character.codePointAt(0)!.toString(16)}_`);

export function cardTitle(card: Card) {
  switch (card.type) {
    case 'file': return field(card.file) || 'Project file';
    case 'link': return field(card.url) || 'Web link';
    case 'group': return field(card.label) || 'Group';
    case 'text': return field(card.text).trim().split(/\r?\n/u, 1)[0]?.slice(0, 80) || 'Text card';
  }
}

function toward(from: Card, to: Card): Side {
  const x = to.x + to.width / 2 - from.x - from.width / 2;
  const y = to.y + to.height / 2 - from.y - from.height / 2;
  if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'left' : 'right';
  return y < 0 ? 'top' : 'bottom';
}

export function canvasFlow(scene: CanvasScene, selected: Set<string>) {
  const cards = new Map(scene.cards.map((card) => [card.id, card]));
  const nodes: FlowCard[] = scene.cards.map((card) => ({
    id: flowId(card.id), type: 'canvas-card', position: { x: card.x, y: card.y },
    width: card.width, height: card.height, data: { card }, ariaLabel: cardTitle(card),
    class: card.type === 'group' ? 'lode-canvas-group-node' : undefined, zIndex: card.type === 'group' ? 0 : 2,
    dragHandle: '.lode-canvas-card-header', selected: selected.has(`n:${card.id}`),
  }));
  const edges: FlowConnection[] = scene.connections.map((connection) => {
    const from = cards.get(connection.fromNode)!;
    const to = cards.get(connection.toNode)!;
    const color = canvasColor(connection.color);
    const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 };
    return {
      id: flowId(connection.id), source: flowId(from.id), target: flowId(to.id),
      sourceHandle: side(connection.fromSide) ?? toward(from, to), targetHandle: side(connection.toSide) ?? toward(to, from),
      markerStart: connection.fromEnd === 'arrow' ? marker : undefined,
      markerEnd: connection.toEnd === 'arrow' || connection.toEnd === undefined ? marker : undefined,
      style: color ? `stroke:${color}` : undefined, label: field(connection.label), labelShowBg: true,
      data: { connection }, selected: selected.has(`e:${connection.id}`), zIndex: 1,
    };
  });
  return { nodes, edges };
}
