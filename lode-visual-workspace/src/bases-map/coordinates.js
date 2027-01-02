export function coordinates(value) {
  const parts = typeof value === 'string' ? value.split(',') : value;
  if (!Array.isArray(parts) || parts.length !== 2) return null;
  const convert = (part) => typeof part === 'number' ? part : typeof part === 'string' && part.trim() ? Number(part) : NaN;
  const [lat, lon] = parts.map(convert);
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

const titleFor = (path) => path.split('/').at(-1).replace(/\.md$/iu, '');

export function mapPins(snapshot, maximum = 5000) {
  const column = (name) => snapshot.columns.findIndex(({ id }) => id === name || id === 'note.' + name || 'note.' + id === name);
  const position = column(snapshot.options.coordinates);
  const title = column(snapshot.options.title);
  const color = column(snapshot.options.color);
  if (position < 0) return { missingColumn: true, pins: [], invalid: 0, omitted: 0 };
  const pins = [];
  let invalid = 0;
  const count = Math.min(snapshot.total, maximum);
  for (let offset = 0; offset < count; offset += 500) {
    for (const row of snapshot.readRows(offset, Math.min(500, count - offset))) {
      const point = coordinates(row.values[position]);
      if (!point) { invalid++; continue; }
      pins.push({ ...point, path: row.path, title: String(row.values[title] ?? titleFor(row.path)),
        color: String(row.values[color] ?? ''), values: row.values });
    }
  }
  return { missingColumn: false, pins, invalid, omitted: snapshot.total - count };
}

export function fitPins(pins, width, height) {
  if (!pins.length) return { lon: 0, lat: 0, zoom: 1 };
  const longitudes = pins.map(({ lon }) => (lon + 360) % 360).sort((a, b) => a - b);
  let start = longitudes[0], gap = 0;
  for (const [index, longitude] of longitudes.entries()) {
    const next = longitudes[index + 1] ?? longitudes[0] + 360;
    if (next - longitude > gap) { gap = next - longitude; start = next % 360; }
  }
  const south = Math.min(...pins.map(({ lat }) => lat));
  const north = Math.max(...pins.map(({ lat }) => lat));
  const scale = Math.min(width / 360, height / 180);
  const lon = (start + (360 - gap) / 2 + 180) % 360 - 180;
  return { lon, lat: (south + north) / 2, zoom: Math.max(1, Math.min(32,
    (width - 64) / (scale * Math.max(4, 360 - gap)), (height - 64) / (scale * Math.max(4, north - south)))) };
}
