export type Point = { x: number; y: number };
export type Corners = [Point, Point, Point, Point];

export function fullPage(): Corners {
  return [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
}

export function moveCorner(corners: Corners, index: number, point: Point): Corners {
  const next: Corners = [...corners];
  next[index] = { x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) };
  // Keep the crop convex and prevent corners from crossing or collapsing.
  return next.every((a, i) => {
    const b = next[(i + 1) % 4], c = next[(i + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0.001;
  }) ? next : corners;
}

export function projectPage([a, b, c, d]: Corners) {
  // Map the output rectangle to the crop with a projective transform.
  const dx = a.x - b.x + c.x - d.x, dy = a.y - b.y + c.y - d.y;
  const bx = b.x - c.x, by = b.y - c.y, cx = d.x - c.x, cy = d.y - c.y;
  const det = bx * cy - cx * by;
  const g = (dx * cy - cx * dy) / det, h = (bx * dy - dx * by) / det;
  const xx = b.x * (1 + g) - a.x, xy = d.x * (1 + h) - a.x;
  const yx = b.y * (1 + g) - a.y, yy = d.y * (1 + h) - a.y;
  return (u: number, v: number) => {
    const scale = 1 + g * u + h * v;
    return { x: (a.x + xx * u + xy * v) / scale, y: (a.y + yx * u + yy * v) / scale };
  };
}
