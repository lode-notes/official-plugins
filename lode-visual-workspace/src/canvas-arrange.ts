import { cardGeometry, coordinateLimit, type CanvasScene, type Card } from './canvas-document.ts';

export const canvasGrid = 24;
export type Arrangement =
  'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'space-x' | 'space-y' | 'row' | 'grid';

function bounds(cards: Card[]) {
  return {
    left: Math.min(...cards.map(({ x }) => x)),
    top: Math.min(...cards.map(({ y }) => y)),
    right: Math.max(...cards.map(({ x, width }) => x + width)),
    bottom: Math.max(...cards.map(({ y, height }) => y + height)),
  };
}

export function arrangeCards(cards: Card[], action: Arrangement): Card[] {
  if (cards.length < 2) return cards;
  const { left, top, right, bottom } = bounds(cards);
  switch (action) {
    case 'left': return cards.map((card) => cardGeometry(card, left, card.y));
    case 'center': return cards.map((card) => cardGeometry(card, (left + right - card.width) / 2, card.y));
    case 'right': return cards.map((card) => cardGeometry(card, right - card.width, card.y));
    case 'top': return cards.map((card) => cardGeometry(card, card.x, top));
    case 'middle': return cards.map((card) => cardGeometry(card, card.x, (top + bottom - card.height) / 2));
    case 'bottom': return cards.map((card) => cardGeometry(card, card.x, bottom - card.height));
    case 'space-x':
    case 'space-y': {
      if (cards.length < 3) return cards;
      const horizontal = action === 'space-x';
      const [axis, size, start, end] = horizontal
        ? ['x', 'width', left, right] as const : ['y', 'height', top, bottom] as const;
      const ordered = [...cards].sort((a, b) => a[axis] - b[axis]);
      const gap = Math.max(0, (end - start - cards.reduce((sum, card) => sum + card[size], 0)) / (cards.length - 1));
      let position = start;
      return ordered.map((card) => {
        const moved = horizontal ? cardGeometry(card, position, card.y) : cardGeometry(card, card.x, position);
        position += card[size] + gap;
        return moved;
      });
    }
    case 'row':
    case 'grid': {
      const row = action === 'row';
      const columns = row ? cards.length : Math.ceil(Math.sqrt(cards.length));
      const ordered = [...cards].sort((a, b) => row ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x);
      const widths = Array<number>(columns).fill(0);
      const heights = Array<number>(Math.ceil(cards.length / columns)).fill(0);
      ordered.forEach(({ width, height }, index) => {
        const column = index % columns;
        const line = Math.floor(index / columns);
        widths[column] = Math.max(widths[column], width);
        heights[line] = Math.max(heights[line], height);
      });
      const offsets = (sizes: number[], start: number) => sizes.map((size) => {
        const offset = start;
        start += size + canvasGrid;
        return offset;
      });
      const xs = offsets(widths, left);
      const ys = offsets(heights, top);
      return ordered.map((card, index) => cardGeometry(card, xs[index % columns], ys[Math.floor(index / columns)]));
    }
  }
}

export function frameCards(cards: Card[]): Pick<Card, 'x' | 'y' | 'width' | 'height'> | undefined {
  if (!cards.length) return;
  const { left, top, right, bottom } = bounds(cards);
  const x = Math.max(-coordinateLimit, Math.floor(left - canvasGrid));
  const y = Math.max(-coordinateLimit, Math.floor(top - canvasGrid * 2));
  const width = Math.ceil(right + canvasGrid - x);
  const height = Math.ceil(bottom + canvasGrid - y);
  if (width > coordinateLimit || height > coordinateLimit) return;
  return { x, y, width, height };
}

export function connectedSelection(scene: CanvasScene, selected: Card[]): CanvasScene {
  const ids = new Set(selected.map(({ id }) => id));
  const groups = selected.filter(({ type }) => type === 'group');
  const cards = scene.cards.filter((card) => ids.has(card.id) || groups.some((group) =>
    card.x >= group.x && card.y >= group.y && card.x + card.width <= group.x + group.width &&
    card.y + card.height <= group.y + group.height));
  const included = new Set(cards.map(({ id }) => id));
  return { cards, connections: scene.connections.filter(({ fromNode, toNode }) => included.has(fromNode) && included.has(toNode)) };
}

export function copyScene({ cards, connections }: CanvasScene, center?: { x: number; y: number }): CanvasScene {
  const { left, top, right, bottom } = bounds(cards);
  // Clamp the translation as a whole so copied cards retain their relative positions.
  const offset = (axis: 'x' | 'y', min: number, middle: number) => {
    const max = Math.max(...cards.map((card) => card[axis]));
    const low = -coordinateLimit - min;
    const high = coordinateLimit - max;
    const desired = center ? Math.round(center[axis] - middle) : high >= canvasGrid ? canvasGrid : -canvasGrid;
    return Math.max(low, Math.min(high, desired));
  };
  const x = offset('x', left, (left + right) / 2);
  const y = offset('y', top, (top + bottom) / 2);
  const ids = new Map(cards.map(({ id }) => [id, crypto.randomUUID()]));
  return {
    cards: cards.map((card) => ({ ...card, id: ids.get(card.id)!, x: card.x + x, y: card.y + y })),
    connections: connections.map((edge) => ({
      ...edge, id: crypto.randomUUID(), fromNode: ids.get(edge.fromNode)!, toNode: ids.get(edge.toNode)!,
    })),
  };
}
