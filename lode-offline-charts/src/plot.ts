import type { ChartChoices, Dataset, Column } from './data.ts';

export function numericTableValue(value: string) {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN;
}

export const sameColumn = (a: Column, b: Column) => a.name === b.name && a.occurrence === b.occurrence;

export function chartPoints(config: ChartChoices, data: Dataset) {
  const xIndex = data.columns.findIndex((ref) => sameColumn(config.x, ref));
  const yIndex = data.columns.findIndex((ref) => sameColumn(config.y, ref));
  if (xIndex < 0 || yIndex < 0) throw new Error('A saved axis column is missing. Restore the header or update the chart settings in Source view.');
  const points: { label: string; x: number; y: number }[] = [];
  let valid = 0;
  for (const [index, row] of data.rows.entries()) {
    const label = row[xIndex]?.trim() ?? '';
    const x = config.type === 'scatter' ? numericTableValue(label) : index;
    const y = numericTableValue(row[yIndex]?.trim() ?? '');
    if (!label || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (++valid <= 1000) points.push({ label, x, y });
  }
  return { points, skipped: data.rows.length - valid, valid };
}

const svgNs = 'http://www.w3.org/2000/svg';
const numbers = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6, notation: 'compact' });

function svgNode<K extends keyof SVGElementTagNameMap>(document: Document, tag: K, attributes: Record<string, string | number> = {}, text?: string) {
  const node = document.createElementNS(svgNs, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

function shortLabel(label: string, max = 18) {
  return label.length > max ? label.slice(0, max - 1) + '…' : label;
}

function domain(values: number[], zero: boolean) {
  const min = Math.min(...values, ...(zero ? [0] : []));
  const max = Math.max(...values, ...(zero ? [0] : []));
  const factor = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const low = min / factor;
  const high = max / factor;
  return low === high ? { position: () => 0.5, tick: () => min, flat: true }
    : { position: (value: number) => (value / factor - low) / (high - low), tick: (index: number) => ((1 - index) * low + index * high) * factor, flat: false };
}

export function message(text: string, doc = document) {
  const detail = doc.createElement('p');
  detail.className = 'lode-chart-detail';
  detail.textContent = text;
  return detail;
}

export function drawChart(config: ChartChoices, data: Dataset, document = globalThis.document, t = (text: string) => text) {
  const { points, skipped, valid } = chartPoints(config, data);
  if (!points.length) return message(t('No plottable rows. Use numbers for the Y axis and, for scatter charts, the X axis.'), document);
  const figure = document.createElement('figure');
  figure.className = 'lode-chart-figure';
  const xName = config.x.name || 'X';
  const yName = config.y.name || 'Y';
  const caption = document.createElement('figcaption');
  caption.textContent = t('{y} by {x}').replace('{y}', () => yName).replace('{x}', () => xName);
  figure.append(caption);

  const svg = svgNode(document, 'svg', { viewBox: '0 0 640 290', role: 'img', 'aria-label': t('{type} chart: {caption}, {count} points')
    .replace('{type}',t(config.type)).replace('{count}',String(points.length)).replace('{caption}',() => caption.textContent ?? '') });
  const left = 78, right = 608, top = 16, bottom = 222;
  const width = right - left, height = bottom - top;
  const plotX = domain(points.map(({ x }) => x), false);
  const plotY = domain(points.map(({ y }) => y), config.type === 'bar');
  const spacing = width / points.length;
  const x = (point: typeof points[number], index: number) => config.type === 'scatter' ? left + width * plotX.position(point.x) : left + (index + 0.5) * spacing;
  const y = (value: number) => bottom - height * plotY.position(value);
  const grid = svgNode(document, 'g', { class: 'lode-chart-grid' });
  const labels = svgNode(document, 'g', { class: 'lode-chart-label' });
  for (const tick of plotY.flat ? [0.5] : [0, 0.25, 0.5, 0.75, 1]) {
    const at = bottom - tick * height;
    grid.append(svgNode(document, 'line', { x1: left, x2: right, y1: at, y2: at }));
    labels.append(svgNode(document, 'text', { x: left - 8, y: at + 4, 'text-anchor': 'end' }, numbers.format(plotY.tick(tick))));
  }
  if (config.type === 'scatter') {
    for (const tick of plotX.flat ? [0.5] : [0, 0.25, 0.5, 0.75, 1]) {
      labels.append(svgNode(document, 'text', { x: left + tick * width, y: bottom + 19, 'text-anchor': 'middle' }, numbers.format(plotX.tick(tick))));
    }
  } else {
    const count = Math.min(points.length, 5);
    for (let tick = 0; tick < count; tick++) {
      const index = count === 1 ? 0 : Math.round(tick * (points.length - 1) / (count - 1));
      const at = x(points[index], index);
      labels.append(svgNode(document, 'text', { x: Math.max(left, Math.min(right, at)), y: bottom + 19, 'text-anchor': at < left + 35 ? 'start' : at > right - 35 ? 'end' : 'middle' }, shortLabel(points[index].label, 13)));
    }
  }
  grid.append(svgNode(document, 'path', { d: `M${left} ${top}V${bottom}H${right}` }));
  labels.append(svgNode(document, 'text', { x: (left + right) / 2, y: 277, 'text-anchor': 'middle' }, shortLabel(xName, 55)),
    svgNode(document, 'text', { transform: `translate(16 ${(top + bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, shortLabel(yName, 25)));
  svg.append(grid, labels);

  const marks = svgNode(document, 'g', { class: 'lode-chart-marks' });
  if (config.type === 'line') marks.append(svgNode(document, 'polyline', { points: points.map((point, index) => `${x(point, index)},${y(point.y)}`).join(' ') }));
  for (const [index, point] of points.entries()) {
    const cx = x(point, index), cy = y(point.y);
    const barWidth = Math.min(64, spacing * 0.76);
    const mark = config.type === 'bar'
      ? svgNode(document, 'rect', { x: cx - barWidth / 2, y: Math.min(cy, y(0)), width: barWidth, height: Math.max(0.6, Math.abs(y(0) - cy)) })
      : svgNode(document, 'circle', { cx, cy, r: points.length > 160 ? 2 : 3.5 });
    mark.append(svgNode(document, 'title', {}, `${shortLabel(point.label, 200)}: ${point.y}`));
    marks.append(mark);
  }
  svg.append(marks);
  figure.append(svg);
  const notes = [valid > points.length && t('Showing the first {shown} of {total} plottable rows.')
    .replace('{shown}',String(points.length)).replace('{total}',String(valid)),
    skipped > 0 && t('Rows skipped due to missing or non-numeric values: {count}').replace('{count}',String(skipped))].filter(Boolean);
  if (notes.length) figure.append(message(notes.join(' '), document));
  return figure;
}
