import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force';
import type { GraphDisplay } from './settings';
import type { SceneEdge, SceneNode } from './scene';

export function sizeGraphNodes(nodes: SceneNode[], scale: number): SceneNode[] {
  if (scale === 1) return nodes;
  return nodes.map(({ x, y, width, height, ...node }) => ({
    ...node, x: x + width * (1 - scale) / 2, y: y + height * (1 - scale) / 2,
    width: width * scale, height: height * scale,
  }));
}

export function forceGraphLayout(nodes: SceneNode[], edges: readonly SceneEdge[],
  display: Pick<GraphDisplay, 'centerStrength' | 'repelStrength' | 'linkStrength' | 'linkDistance'>, center?: string): SceneNode[] {
  if (nodes.length < 2) return nodes;
  const points = nodes.map((node) => {
    const x = node.x + node.width / 2, y = node.y + node.height / 2;
    return { ...node, x, y, fx: node.id === center ? x : null, fy: node.id === center ? y : null };
  });
  const anchor = points.find(({ id }) => id === center);
  const average = (axis: 'x' | 'y') => points.reduce((sum, node) => sum + node[axis], 0) / points.length;
  const links = edges.map(({ from, to }) => ({ source: from, target: to }));
  // Bound synchronous work on large project graphs; the quadtree forces handle nearby nodes first.
  const ticks = Math.max(4, Math.min(90, Math.floor(150_000 / (nodes.length + edges.length))));
  forceSimulation(points).stop()
    .alphaDecay(1 - Math.pow(.03, 1 / ticks))
    .force('center-x', forceX(anchor?.x ?? average('x')).strength(display.centerStrength))
    .force('center-y', forceY(anchor?.y ?? average('y')).strength(display.centerStrength))
    .force('repel', forceManyBody().strength(-display.repelStrength))
    .force('link', forceLink<typeof points[number], typeof links[number]>(links)
      .id(({ id }) => id).distance(display.linkDistance).strength(display.linkStrength))
    .force('collide', forceCollide<typeof points[number]>(({ width, height }) => Math.hypot(width, height) / 2 + 5))
    .tick(ticks);
  return nodes.map((node, index) => ({
    ...node, x: points[index].x - node.width / 2, y: points[index].y - node.height / 2,
  }));
}
