import { canvasColor, field, side, type CanvasScene } from './canvas-document';
import type { CanvasNode, VisualWorkspaceHost } from './host';
import { boundsFor, edgeGeometry, type SceneEdge } from './scene';

export type CanvasImageBoard = {
  nodes: readonly CanvasNode[];
  edges: readonly SceneEdge[];
  backgrounds: ReadonlyMap<string, string>;
};
export type CanvasImageView = { x: number; y: number; scale: number; width: number; height: number };

export function draftImageBoard({ cards, connections }: CanvasScene): CanvasImageBoard {
  return {
    nodes: cards.map((card) => ({ ...card, color: canvasColor(card.color),
      text: field(card[{ text: 'text', file: 'file', link: 'url', group: 'label' }[card.type]]),
      subpath: field(card.subpath) })),
    edges: connections.map((edge) => ({
      id: edge.id, from: edge.fromNode, to: edge.toNode, color: canvasColor(edge.color), label: field(edge.label),
      fromSide: side(edge.fromSide), toSide: side(edge.toSide),
      fromArrow: edge.fromEnd === 'arrow', toArrow: edge.toEnd === 'arrow' || edge.toEnd === undefined,
    })),
    backgrounds: new Map(cards.filter(({ type, background }) => type === 'group' && field(background))
      .map(({ id, background }) => [id, field(background)])),
  };
}

function markdownText(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, tr, pre, br')) {
    element.after('\n');
  }
  return template.content.textContent?.trim() ?? '';
}

function noteText(host: VisualWorkspaceHost, node: CanvasNode, signal: AbortSignal) {
  let stop: (() => void) | undefined;
  let abort: (() => void) | undefined;
  return new Promise<string | undefined>((resolve, reject) => {
    signal.throwIfAborted();
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    stop = host.watchCanvasNote?.(node.text, signal, resolve);
  }).finally(() => {
    if (abort) signal.removeEventListener('abort', abort);
    stop?.();
  }).then((source) => {
    const note = source === undefined ? undefined : host.canvasNote?.(source, node.subpath ?? '');
    return note && markdownText(note.html);
  });
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, height: number) {
  if (width <= 0 || height < 16) return;
  for (const paragraph of text.slice(0, 16_000).split(/\r?\n/u)) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/u)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        ctx.fillText(line, x, y, width);
        y += 18;
        height -= 18;
        if (height < 16) return;
        line = word;
      } else line = next;
    }
    if (line) ctx.fillText(line, x, y, width);
    y += 18;
    height -= 18;
    if (height < 16) return;
  }
}

async function drawImage(ctx: CanvasRenderingContext2D, host: VisualWorkspaceHost, path: string,
  x: number, y: number, width: number, height: number, cover: boolean, signal: AbortSignal) {
  if (width <= 0 || height <= 0) return;
  const url = URL.createObjectURL(await host.canvasImage(path, signal));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    signal.throwIfAborted();
    const fit = (cover ? Math.max : Math.min)(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * fit, h = image.naturalHeight * fit;
    ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
  } finally { URL.revokeObjectURL(url); }
}

export async function renderCanvasPng(board: CanvasImageBoard, view: CanvasImageView | undefined, scale: number,
  masked: boolean, surface: HTMLElement, files: ReadonlySet<string>, host: VisualWorkspaceHost, signal: AbortSignal) {
  const t = (message: string) => host.t?.(message) ?? message;
  const byId = new Map(board.nodes.map((node) => [node.id, node]));
  const edges = board.edges.flatMap((edge) => {
    const from = byId.get(edge.from), to = byId.get(edge.to);
    return from && to ? [{ ...edge, ...edgeGeometry(edge, from, to) }] : [];
  });
  const bounds = boundsFor(view ? board.nodes : [...board.nodes, ...edges.flatMap((edge) => [
    ...edge.controls.map(({ x, y }) => ({ x, y, width: 0, height: 0 })),
    ...(!masked && edge.label ? [{ x: edge.x - 120, y: edge.y - 10, width: 240, height: 20 }] : []),
  ])]);
  if (!bounds) throw new Error(t('There are no cards to export.'));
  const camera = view ?? { x: 24 - bounds.x, y: 24 - bounds.y, scale: 1, width: bounds.width + 48, height: bounds.height + 48 };
  const width = Math.ceil(camera.width * scale), height = Math.ceil(camera.height * scale);
  if (width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 16_000_000) {
    throw new Error(t('This image is too large. Choose a smaller scale or export the current viewport.'));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('Could not create the PNG image.'));
  const styles = getComputedStyle(surface);
  const theme = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  const paper = theme('--paper', '#fff'), card = theme('--surface', '#fff');
  const line = theme('--line', '#bbb'), ink = theme('--text', '#222'), muted = theme('--muted', '#666');
  const font = styles.fontFamily || 'sans-serif';
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  ctx.setTransform(scale * camera.scale, 0, 0, scale * camera.scale, scale * camera.x, scale * camera.y);
  ctx.lineWidth = 2;
  const visible = board.nodes.filter(({ x, y, width, height }) =>
    (x + width) * camera.scale + camera.x > 0 && x * camera.scale + camera.x < camera.width &&
    (y + height) * camera.scale + camera.y > 0 && y * camera.scale + camera.y < camera.height);
  const hasFile = (path: string) => files.has(path) && host.safeRelative(path);
  let omitted = 0;

  async function drawCard(node: CanvasNode) {
    signal.throwIfAborted();
    const { x, y, width: w, height: h, type, text, color } = node;
    const group = type === 'group';
    const outline = new Path2D();
    outline.roundRect(x, y, w, h, 8);
    ctx.save();
    ctx.clip(outline);
    try {
      ctx.fillStyle = group ? (color ?? line) : card;
      ctx.globalAlpha = group ? .16 : 1;
      ctx.fill(outline);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color ?? line;
      ctx.stroke(outline);
      ctx.fillStyle = muted;
      if (masked) {
        ctx.fillRect(x + 10, y + 12, Math.max(0, Math.min(w - 20, 48)), 5);
        return;
      }
      const image = group ? board.backgrounds.get(node.id) : type === 'file' ? text : undefined;
      if (image && hasFile(image) && host.imageType(image)) {
        try {
          if (group) ctx.globalAlpha = .4;
          await drawImage(ctx, host, image, x, y + (group ? 0 : 30), w, h - (group ? 0 : 30), group, signal);
        } catch { signal.throwIfAborted(); omitted++; }
        finally { ctx.globalAlpha = 1; }
      }
      ctx.fillStyle = ink;
      ctx.textBaseline = 'top';
      ctx.font = `600 14px ${font}`;
      const title = type === 'file' && text ? `${host.fileName(text)}${node.subpath ?? ''}` : group ? text || t('Group') : '';
      if (title && w > 20) ctx.fillText(title, x + 10, y + 9, w - 20);
      ctx.font = `14px ${font}`;
      if (type === 'text' || type === 'link') {
        const body = type === 'text' ? markdownText(host.renderMarkdown(text.slice(0, 16_000))) : text;
        drawText(ctx, body, x + 10, y + 9, w - 20, h - 10);
      } else if (type === 'file' && host.isMarkdown(text) && hasFile(text)) {
        try {
          if (host.watchCanvasNote && host.canvasNote) {
            const body = await noteText(host, node, signal);
            if (body === undefined) omitted++;
            else drawText(ctx, body, x + 10, y + 30, w - 20, h - 30);
          } else omitted++;
        } catch { signal.throwIfAborted(); omitted++; }
      } else if (type === 'file' && text && !hasFile(text)) omitted++;
    } finally { ctx.restore(); }
  }

  try {
    for (const group of visible.filter(({ type }) => type === 'group')) await drawCard(group);
    for (const edge of edges) {
      ctx.strokeStyle = ctx.fillStyle = edge.color ?? muted;
      ctx.stroke(new Path2D(edge.path));
      for (const { x, y, dx, dy } of [...(edge.fromArrow ? [edge.start] : []), ...(edge.toArrow ? [edge.end] : [])]) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 10 * dx - 4 * dy, y + 10 * dy + 4 * dx);
        ctx.lineTo(x + 10 * dx + 4 * dy, y + 10 * dy - 4 * dx);
        ctx.fill();
      }
      if (edge.label && !masked) {
        ctx.font = `14px ${font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 5;
        ctx.strokeStyle = paper;
        ctx.fillStyle = ink;
        ctx.strokeText(edge.label, edge.x, edge.y, 240);
        ctx.fillText(edge.label, edge.x, edge.y, 240);
        ctx.lineWidth = 2;
        ctx.textAlign = 'start';
      }
    }
    for (const item of visible.filter(({ type }) => type !== 'group')) await drawCard(item);
    signal.throwIfAborted();
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error(t('Could not create the PNG image.'))), 'image/png'));
    signal.throwIfAborted();
    return { png, omitted };
  } finally { canvas.width = canvas.height = 0; }
}
