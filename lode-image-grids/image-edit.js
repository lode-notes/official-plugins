const imageEditControls = (html) => `
  <div data-image-stage style="position:relative;justify-self:center;max-width:100%;touch-action:none;cursor:crosshair">
    <span data-selection hidden style="position:absolute;pointer-events:none;outline:2px dashed white;box-shadow:0 0 0 2px black"></span>
  </div>
  <div style="display:flex;flex-wrap:wrap;gap:.5em">
    <button type="button" data-turn="-1">${html('Rotate left')}</button>
    <button type="button" data-turn="1">${html('Rotate right')}</button>
    <button type="button" data-crop disabled>${html('Crop selection')}</button>
    <button type="button" data-redact disabled>${html('Redact selection')}</button>
    <button type="button" data-clear disabled>${html('Clear selection')}</button>
    <button type="button" data-reset disabled>${html('Reset edits')}</button>
  </div>
  <small>${html('Drag on the image to select an area to crop or permanently cover.')}</small>
  <details>
    <summary>${html('Enter selection coordinates (px)')}</summary>
    <div style="display:flex;flex-wrap:wrap;gap:.5em">
      <label>${html('Left')} <input name="left" type="number" min="0" step="1" style="width:6em"></label>
      <label>${html('Top')} <input name="top" type="number" min="0" step="1" style="width:6em"></label>
      <label>${html('Selection width')} <input name="selection-width" type="number" min="1" step="1" style="width:6em"></label>
      <label>${html('Selection height')} <input name="selection-height" type="number" min="1" step="1" style="width:6em"></label>
    </div>
  </details>`;

function imageEditor(root, source, settings, onChange, t) {
  const stage = root.querySelector('[data-image-stage]');
  const outline = stage.firstElementChild;
  const coordinates = [...root.querySelectorAll('details input')];
  const crop = root.querySelector('[data-crop]');
  const redact = root.querySelector('[data-redact]');
  const clear = root.querySelector('[data-clear]');
  const reset = root.querySelector('[data-reset]');
  let canvas, selection, drag;

  function select(rectangle, updateFields = true) {
    selection = rectangle;
    outline.hidden = crop.disabled = redact.disabled = !rectangle;
    if (updateFields) coordinates.forEach((field, i) => { field.value = rectangle?.[i] ?? ''; });
    clear.disabled = !coordinates.some((field) => field.value !== '');
    if (rectangle) {
      const [x, y, w, h] = rectangle;
      outline.style.left = `${100 * x / canvas.width}%`;
      outline.style.top = `${100 * y / canvas.height}%`;
      outline.style.width = `${100 * w / canvas.width}%`;
      outline.style.height = `${100 * h / canvas.height}%`;
    }
  }

  function releaseCanvas() {
    if (!canvas) return;
    canvas.remove();
    canvas.width = canvas.height = 0;
  }

  function draw(width, height, paint, edited = true) {
    const next = document.createElement('canvas');
    next.width = width;
    next.height = height;
    next.style.cssText = 'display:block;width:100%;height:auto';
    next.setAttribute('role', 'img');
    next.setAttribute('aria-label', t('Image being edited'));
    const context = next.getContext('2d');
    if (!context) throw new Error(t('Image processing is unavailable.'));
    paint(context);
    releaseCanvas();
    canvas = next;
    stage.style.width = `min(100%, ${width}px, ${34 * width / height}vh)`;
    stage.prepend(canvas);
    select(undefined);
    reset.disabled = !edited;
    onChange(true);
  }

  function restore() {
    draw(source.naturalWidth, source.naturalHeight, (context) => context.drawImage(source, 0, 0), false);
  }

  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    return [
      Math.max(0, Math.min(canvas.width, (event.clientX - bounds.left) * canvas.width / bounds.width)),
      Math.max(0, Math.min(canvas.height, (event.clientY - bounds.top) * canvas.height / bounds.height)),
    ];
  }

  function dragSelection(event) {
    const [x, y] = point(event);
    const left = Math.floor(Math.min(x, drag.x));
    const top = Math.floor(Math.min(y, drag.y));
    const width = Math.ceil(Math.max(x, drag.x)) - left;
    const height = Math.ceil(Math.max(y, drag.y)) - top;
    select(x !== drag.x && y !== drag.y && width && height ? [left, top, width, height] : undefined);
    onChange(false);
  }

  stage.onpointerdown = (event) => {
    if (!canvas || stage.closest('fieldset').disabled || drag || event.button !== 0) return;
    const [x, y] = point(event);
    drag = { id: event.pointerId, x, y };
    stage.setPointerCapture(event.pointerId);
    dragSelection(event);
  };
  stage.onpointermove = (event) => { if (drag?.id === event.pointerId) dragSelection(event); };
  stage.onpointerup = (event) => {
    if (drag?.id !== event.pointerId) return;
    dragSelection(event);
    drag = undefined;
  };
  stage.onlostpointercapture = () => {
    if (!drag) return;
    drag = undefined;
    clear.click();
  };

  for (const field of coordinates) field.oninput = () => {
    const values = coordinates.map((input) => input.valueAsNumber);
    const [x, y, width, height] = values;
    const valid = values.every(Number.isSafeInteger) && x >= 0 && y >= 0 && width > 0 && height > 0
      && x + width <= canvas.width && y + height <= canvas.height;
    select(valid ? values : undefined, false);
    onChange(false);
  };
  for (const button of root.querySelectorAll('[data-turn]')) button.onclick = () => {
    const clockwise = button.dataset.turn === '1';
    const { width, height } = canvas;
    draw(height, width, (context) => {
      context.translate(clockwise ? height : 0, clockwise ? 0 : width);
      context.rotate(clockwise ? Math.PI / 2 : -Math.PI / 2);
      context.drawImage(canvas, 0, 0);
    });
  };
  crop.onclick = () => {
    const [x, y, width, height] = selection;
    draw(width, height, (context) => context.drawImage(canvas, x, y, width, height, 0, 0, width, height));
  };
  redact.onclick = () => {
    const context = canvas.getContext('2d');
    context.fillStyle = settings?.['redaction-color'] === 'White' ? '#fff' : '#000';
    context.fillRect(...selection);
    select(undefined);
    reset.disabled = false;
    onChange(false);
  };
  clear.onclick = () => { select(undefined); onChange(false); };
  reset.onclick = restore;
  return { restore, releaseCanvas, get canvas() { return canvas; }, get pending() { return !clear.disabled; } };
}
