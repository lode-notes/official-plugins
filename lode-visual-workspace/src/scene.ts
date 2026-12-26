export interface Rect { x: number; y: number; width: number; height: number }
export type Side = 'top' | 'right' | 'bottom' | 'left';
export interface SceneNode extends Rect { id: string }
export interface SceneEdge {
  id: string;
  from: string;
  to: string;
  fromSide?: Side;
  toSide?: Side;
  fromArrow?: boolean;
  toArrow?: boolean;
  label?: string;
  color?: string;
}

export function boundsFor(rects: readonly Rect[]): Rect | undefined {
  if (!rects.length) return;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { x, y, width, height } of rects) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function fitView(bounds: Rect | undefined, width: number, height: number) {
  if (!bounds || !width || !height) return { x: width / 2, y: height / 2, scale: 1 };
  const scale = Math.min(1, Math.max(1, width - 48) / bounds.width, Math.max(1, height - 48) / bounds.height);
  return { x: width / 2 - (bounds.x + bounds.width / 2) * scale,
    y: height / 2 - (bounds.y + bounds.height / 2) * scale, scale };
}

function facing(from: Rect, to: Rect): Side {
  const dx = to.x + to.width / 2 - from.x - from.width / 2;
  const dy = to.y + to.height / 2 - from.y - from.height / 2;
  return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'top' : 'bottom');
}

function port(rect: Rect, side: Side) {
  const dx = side === 'left' ? -1 : side === 'right' ? 1 : 0;
  const dy = side === 'top' ? -1 : side === 'bottom' ? 1 : 0;
  return { x: rect.x + (1 + dx) * rect.width / 2, y: rect.y + (1 + dy) * rect.height / 2, dx, dy };
}

export function edgeGeometry(edge: SceneEdge, from: Rect, to: Rect) {
  const a = port(from, edge.fromSide ?? facing(from, to));
  const b = port(to, edge.toSide ?? (from === to ? 'top' : facing(to, from)));
  const reach = Math.max(28, Math.min(220, Math.hypot(a.x - b.x, a.y - b.y) / 2));
  const ax = a.x + a.dx * reach, ay = a.y + a.dy * reach;
  const bx = b.x + b.dx * reach, by = b.y + b.dy * reach;
  return { path: `M ${a.x} ${a.y} C ${ax} ${ay} ${bx} ${by} ${b.x} ${b.y}`,
    start: a, end: b, controls: [{ x: ax, y: ay }, { x: bx, y: by }],
    x: (a.x + b.x + 3 * (ax + bx)) / 8, y: (a.y + b.y + 3 * (ay + by)) / 8 };
}
