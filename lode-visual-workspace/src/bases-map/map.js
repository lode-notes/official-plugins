import { t } from '../../../shared/translate.js';
import landPath from './land.json' with { type: 'json' };
import { coordinates, fitPins, mapPins } from './coordinates.js';

const style = `
  .lode-bases-map { display: grid; gap: .5rem; color: var(--text); }
  .lode-bases-map__tools { display: flex; flex-wrap: wrap; gap: .35rem; }
  .lode-bases-map__viewport { position: relative; overflow: hidden; touch-action: none; cursor: grab;
    background: color-mix(in srgb, var(--accent) 14%, var(--field)); border: 1px solid var(--line); border-radius: .5rem; }
  .lode-bases-map__viewport:active { cursor: grabbing; }
  .lode-bases-map__viewport canvas { display: block; width: 100%; height: 100%; }
  .lode-bases-map__pin { position: absolute; display: grid; place-content: center; width: 24px; height: 24px;
    border: 2px solid white; border-radius: 50%; color: white; background: var(--pin-color, #216383);
    transform: translate(-50%, -50%); box-shadow: 0 1px 5px #0007; cursor: pointer; }
  .lode-bases-map__pin:focus-visible, .lode-bases-map__pin[aria-pressed=true] { outline: 2px solid var(--text); z-index: 2; }
  .lode-bases-map__card { border: 1px solid var(--line); padding: .65rem; border-radius: .5rem; }
  .lode-bases-map__card dl { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: .25rem .75rem; }
  .lode-bases-map__card dd { margin: 0; overflow-wrap: anywhere; }
  .lode-bases-map__places { display: grid; gap: .25rem; max-height: 16rem; overflow: auto; }
  .lode-bases-map__places button { text-align: start; overflow-wrap: anywhere; }
  .lode-bases-map__meta { font-size: .85em; margin: 0; color: var(--muted); }
`;

const text = (value) => Array.isArray(value) ? value.map(text).join(', ') : String(value ?? '');
const element = (tag, name, label) => {
  const node = document.createElement(tag);
  if (name) node.className = 'lode-bases-map__' + name;
  if (label) node.textContent = label;
  return node;
};

function mount(container, context) {
  const { signal } = context;
  const root = element('section');
  root.className = 'lode-bases-map';
  root.setAttribute('aria-label', t('Map'));
  const stylesheet = element('style', '', style);
  const tools = element('div', 'tools');
  const viewport = element('div', 'viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('aria-label', t('Map. Use the arrow keys to pan and plus or minus to zoom.'));
  const canvas = element('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const markers = element('div');
  const card = element('div', 'card');
  card.hidden = true;
  const status = element('p', 'meta', 'Reading places…');
  status.setAttribute('role', 'status');
  const places = element('details');
  const placesTitle = element('summary', '', 'Places');
  const list = element('div', 'places');
  places.append(placesTitle, list);
  viewport.append(canvas, markers);
  root.append(stylesheet, tools, viewport, status, card, places, element('p', 'meta', 'Map data from Natural Earth'));
  container.append(root);

  const world = new Path2D(landPath);
  const painter = canvas.getContext('2d');
  let camera = { lon: 0, lat: 0, zoom: 1 };
  let pins = [];
  let columns = [];
  let active = '';
  let frame = 0;
  let fitPending = true;
  let ready = false;
  let renderedLimit = 0;
  let pointer;
  let initialCenter;
  let initialZoom = 0;
  let savedCenter;
  let savedZoom;
  let expandPlaces;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const wrap = (lon) => ((lon + 180) % 360 + 360) % 360 - 180;
  const scale = () => Math.min(viewport.clientWidth / 360, viewport.clientHeight / 180) * camera.zoom;

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function fit() {
    initialCenter = undefined;
    initialZoom = 0;
    fitPending = true;
    schedule();
  }

  function zoom(factor, fromX = 0, fromY = 0) {
    const before = scale();
    camera.zoom = clamp(camera.zoom * factor, 1, 32);
    const after = scale();
    if (before && after) pan(fromX * (1 - after / before), fromY * (1 - after / before));
    schedule();
  }

  function pan(x, y) {
    const step = scale();
    if (!step) return;
    camera.lon = wrap(camera.lon - x / step);
    camera.lat = clamp(camera.lat + y / step, -90, 90);
    schedule();
  }

  const button = (label, action) => {
    const control = element('button', '', label);
    control.type = 'button';
    control.className = 'secondary';
    control.addEventListener('click', action);
    return control;
  };
  tools.append(button(t('Zoom in'), () => zoom(1.5)), button(t('Zoom out'), () => zoom(1 / 1.5)),
    button(t('Fit places'), fit), button(t('World view'), () => { camera = { lon: 0, lat: 0, zoom: 1 }; schedule(); }));

  function showPlace(pin) {
    active = pin?.path ?? '';
    card.hidden = !pin;
    card.replaceChildren();
    if (!pin) return;
    const heading = element('strong', '', pin.title);
    const coordinateText = `${pin.lat}, ${pin.lon}`;
    const details = element('dl');
    for (const [index, column] of columns.entries()) {
      const value = text(pin.values[index]);
      if (value) details.append(element('dt', '', column.title), element('dd', '', value));
    }
    const actions = element('div', 'tools');
    const copyStatus = element('p', 'meta');
    copyStatus.setAttribute('role', 'status');
    actions.append(button(t('Open note'), () => context.open(pin.path)), button(t('Copy coordinates'), async () => {
      copyStatus.textContent = '';
      try {
        await navigator.clipboard.writeText(coordinateText);
        copyStatus.textContent = t('Coordinates copied');
      } catch {
        copyStatus.textContent = t('Could not copy coordinates');
      }
    }));
    card.append(heading, element('p', 'meta', coordinateText), details, actions, copyStatus);
  }

  function renderList() {
    list.replaceChildren();
    for (const pin of pins.slice(0, renderedLimit)) {
      list.append(button(pin.title, () => {
        camera = { lon: pin.lon, lat: pin.lat, zoom: Math.max(camera.zoom, 4) };
        showPlace(pin);
        schedule();
      }));
    }
    if (renderedLimit < pins.length) list.append(button(t('More places'), () => {
      renderedLimit += 100;
      renderList();
      list.children[renderedLimit - 100]?.focus();
    }));
  }

  function renderMarkers() {
    markers.replaceChildren();
    for (const pin of pins) {
      const marker = element('button', 'pin');
      marker.type = 'button';
      marker.title = pin.title + ' · ' + pin.lat + ', ' + pin.lon;
      marker.setAttribute('aria-label', pin.title);
      if (/^(?:#[0-9a-f]{3,8}|[a-z]{3,24}|rgba?\([0-9.,% /]+\))$/iu.test(pin.color) && CSS.supports('color', pin.color)) {
        marker.style.setProperty('--pin-color', pin.color);
      }
      marker.addEventListener('click', () => { showPlace(pin); schedule(); });
      markers.append(marker);
    }
  }

  function draw() {
    frame = 0;
    if (!painter || signal.aborted) return;
    const width = viewport.clientWidth, height = viewport.clientHeight;
    if (!width || !height) return;
    if (fitPending) {
      camera = fitPins(pins, width, height);
      if (initialCenter) camera = { ...initialCenter, zoom: camera.zoom };
      if (initialZoom) camera.zoom = initialZoom;
      initialCenter = undefined;
      initialZoom = 0;
      fitPending = false;
    }
    const factor = devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * factor) || canvas.height !== Math.round(height * factor)) {
      canvas.width = Math.round(width * factor);
      canvas.height = Math.round(height * factor);
    }
    painter.setTransform(factor, 0, 0, factor, 0, 0);
    painter.clearRect(0, 0, width, height);
    const step = scale();
    const styles = getComputedStyle(root);
    painter.fillStyle = styles.getPropertyValue('--panel').trim() || '#d9d9c8';
    painter.strokeStyle = styles.getPropertyValue('--muted').trim() || '#57696d';
    painter.lineWidth = .5 / step;
    const offset = width / 2 - (camera.lon + 180) * step;
    const top = height / 2 - (90 - camera.lat) * step;
    const worldWidth = step * 360;
    const first = Math.ceil((-offset - worldWidth) / worldWidth);
    const last = Math.floor((width - offset) / worldWidth);
    // Very wide embeds can repeat the same world many times at the minimum zoom.
    for (let copy = Math.max(-8, first); copy <= Math.min(8, last); copy++) {
      painter.setTransform(step * factor, 0, 0, step * factor, (offset + copy * worldWidth) * factor, top * factor);
      painter.fill(world, 'evenodd');
      painter.stroke(world);
    }
    const center = width / 2;
    for (const [index, pin] of pins.entries()) {
      const marker = markers.children[index];
      const x = center + wrap(pin.lon - camera.lon) * step;
      const y = height / 2 - (pin.lat - camera.lat) * step;
      marker.hidden = x < 0 || x > width || y < 0 || y > height;
      marker.style.display = marker.hidden ? 'none' : '';
      marker.style.left = x + 'px';
      marker.style.top = y + 'px';
      marker.setAttribute('aria-pressed', String(pin.path === active));
    }
  }

  const listening = { signal };
  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('button')) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    viewport.setPointerCapture(event.pointerId);
  }, listening);
  viewport.addEventListener('pointermove', (event) => {
    if (pointer?.id !== event.pointerId) return;
    pan(event.clientX - pointer.x, event.clientY - pointer.y);
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  }, listening);
  viewport.addEventListener('lostpointercapture', () => { pointer = undefined; }, listening);
  viewport.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    zoom(event.deltaY < 0 ? 1.25 : .8, event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2);
  }, { signal, passive: false });
  viewport.addEventListener('keydown', (event) => {
    if (event.target !== viewport) return;
    const offsets = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] };
    if (Object.hasOwn(offsets, event.key)) pan(...offsets[event.key]);
    else if (event.key === '+' || event.key === '=') zoom(1.5);
    else if (event.key === '-') zoom(1 / 1.5);
    else return;
    event.preventDefault();
  }, listening);
  const observer = new ResizeObserver(schedule);
  observer.observe(viewport);
  const unsubscribe = context.subscribe((snapshot) => {
    if (!snapshot) {
      status.textContent = t('Waiting for Base results…');
      pins = [];
    } else {
      const height = clamp(snapshot.options.height, 180, 800);
      viewport.style.height = height + 'px';
      const result = mapPins(snapshot);
      pins = result.pins;
      columns = snapshot.columns;
      const center = snapshot.options.center;
      const zoom = Number(snapshot.options.zoom) || 0;
      if (center !== savedCenter || zoom !== savedZoom || (!ready && pins.length)) {
        initialCenter = coordinates(center);
        initialZoom = zoom > 0 ? clamp(zoom, 1, 32) : 0;
        fitPending = true;
      }
      ready ||= pins.length > 0;
      savedCenter = center;
      savedZoom = zoom;
      const expanded = snapshot.options['expand-places'] === true;
      if (expanded !== expandPlaces) {
        places.open = expanded;
        expandPlaces = expanded;
      }
      status.textContent = result.missingColumn ? t('Add the marker coordinates property to the view’s columns.')
        : [`${pins.length} ${pins.length === 1 ? 'place' : 'places'}`, result.invalid && `${result.invalid} without coordinates`,
          result.omitted && `${result.omitted} beyond the map limit`, snapshot.indexing && 'Indexing…'].filter(Boolean).join(' · ');
    }
    placesTitle.textContent = `Places (${pins.length})`;
    places.hidden = !pins.length;
    renderedLimit = 100;
    showPlace(pins.find(({ path }) => path === active));
    renderList();
    renderMarkers();
    schedule();
  });
  return () => {
    unsubscribe();
    observer.disconnect();
    cancelAnimationFrame(frame);
    root.remove();
  };
}

export function registerBasesMap(api) {
  return api.bases?.registerView('map', {
    title: 'Map',
    options: [
      { id: 'coordinates', label: 'Marker coordinates property', type: 'text', default: 'note.coordinates' },
      { id: 'title', label: 'Marker title property', type: 'text', default: 'file.name' },
      { id: 'color', label: 'Marker color property', type: 'text', default: '' },
      { id: 'center', label: 'Initial center (latitude, longitude)', type: 'text', default: '' },
      { id: 'zoom', label: 'Initial zoom (0 = fit, 1–32 = fixed)', type: 'number', default: 0 },
      { id: 'expand-places', label: 'Open the Places list by default', type: 'checkbox', default: false },
      { id: 'height', label: 'Map height (px)', type: 'number', default: 420 },
    ],
    mount,
  });
}
