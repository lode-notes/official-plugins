import { t } from '../translate.js';
import { projectPage, type Corners } from './geometry';

export const filters = ['Color', 'Grayscale', 'High contrast'] as const;
export type CleanupFilter = typeof filters[number];
export type ScanPage = { photo: File; thumbnail: string; corners: Corners; filter: CleanupFilter; turns: number };

function canvas(width: number, height: number) {
  const result = document.createElement('canvas');
  result.width = width;
  result.height = height;
  const context = result.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!context) throw new Error(t('Could not prepare the scan image.'));
  return context;
}

function jpeg(context: CanvasRenderingContext2D) {
  return new Promise<Blob>((resolve, reject) => {
    context.canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error(t('Could not encode the scan image.'))), 'image/jpeg', .88);
  }).finally(() => { context.canvas.width = context.canvas.height = 0; });
}

async function readPhoto(photo: File, limit: number) {
  const image = await createImageBitmap(photo).catch(() => { throw new Error(t('Could not open this photo. Try a JPEG or PNG image.')); });
  try {
    const scale = Math.min(1, limit / Math.max(image.width, image.height));
    const context = canvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    context.fillStyle = '#fff';
    context.fillRect(0, 0, context.canvas.width, context.canvas.height);
    context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height);
    return context;
  } finally { image.close(); }
}

export async function thumbnail(photo: File) {
  return jpeg(await readPhoto(photo, 800));
}

export async function renderScan(page: ScanPage, limit: number) {
  const source = await readPhoto(page.photo, Math.min(4096, limit * 1.5));
  const { width, height } = source.canvas;
  const input = source.getImageData(0, 0, width, height).data;
  source.canvas.width = source.canvas.height = 0;

  const corners = page.corners.map((_, i) => page.corners[(i + 4 - page.turns) % 4]) as Corners;
  const [a, b, c, d] = corners;
  const distance = (p: typeof a, q: typeof a) => Math.hypot((p.x - q.x) * width, (p.y - q.y) * height);
  const wide = (distance(a, b) + distance(c, d)) / 2;
  const tall = (distance(a, d) + distance(b, c)) / 2;
  const scale = Math.min(1, limit / Math.max(wide, tall));
  const w = Math.max(1, Math.round(wide * scale)), h = Math.max(1, Math.round(tall * scale));
  const output = canvas(w, h);
  const frame = output.createImageData(w, h);
  const project = projectPage(corners);

  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const point = project((col + .5) / w, (row + .5) / h);
      const x = Math.max(0, Math.min(width - 1, point.x * width - .5));
      const y = Math.max(0, Math.min(height - 1, point.y * height - .5));
      const left = Math.floor(x), top = Math.floor(y);
      const dx = x - left, dy = y - top;
      const start = (top * width + left) * 4;
      const right = left + 1 < width ? 4 : 0, below = top + 1 < height ? width * 4 : 0;
      const to = (row * w + col) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const i = start + channel;
        const upper = input[i] + (input[i + right] - input[i]) * dx;
        const lower = input[i + below] + (input[i + below + right] - input[i + below]) * dx;
        frame.data[to + channel] = upper + (lower - upper) * dy;
      }
      if (page.filter !== 'Color') {
        const gray = .299 * frame.data[to] + .587 * frame.data[to + 1] + .114 * frame.data[to + 2];
        const value = page.filter === 'High contrast' ? (gray - 128) * 1.7 + 154 : gray;
        frame.data[to] = frame.data[to + 1] = frame.data[to + 2] = value;
      }
      frame.data[to + 3] = 255;
    }
  }
  output.putImageData(frame, 0, 0);
  return { image: await jpeg(output), width: w, height: h };
}
