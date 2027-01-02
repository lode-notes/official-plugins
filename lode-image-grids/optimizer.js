const ImageOptimizer = (() => {
  const formats = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
  const maxBytes = 32 * 1024 * 1024;
  const maxDimension = 8192;
  const maxPixels = 32_000_000;
  const formatOf = (path) => {
    const extension = path.match(/\.(png|jpe?g|webp)$/iu)?.[1].toLowerCase();
    return extension && (extension.startsWith('jp') ? 'image/jpeg' : `image/${extension}`);
  };

  function checkSource(bytes, format) {
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const word = (offset) => offset + 4 <= bytes.length ? data.getUint32(offset) : 0;
    if (format === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return;
    const png = format === 'image/png' && word(0) === 0x89504e47 && word(4) === 0x0d0a1a0a;
    const webp = format === 'image/webp' && word(0) === 0x52494646 && word(8) === 0x57454250;
    if (!png && !webp) throw new Error(t('The image contents do not match its extension.'));

    // PNG uses big-endian chunk lengths and CRCs; WebP uses padded RIFF chunks.
    for (let offset = png ? 8 : 12; offset + 8 <= bytes.length;) {
      const type = word(offset + (png ? 4 : 0));
      const size = data.getUint32(offset + (png ? 0 : 4), webp);
      if (type === 0x6163544c || type === 0x414e494d || // acTL or ANIM
          (webp && type === 0x56503858 && (bytes[offset + 8] & 2))) {
        throw new Error(t('Animated images are not supported.'));
      }
      if (png && type === 0x49444154) break; // APNG requires acTL before IDAT.
      offset += size + (png ? 12 : 8 + size % 2);
    }
  }

  function validSize(width, height) {
    return [width, height].every((value) => Number.isInteger(value) && value > 0 && value <= maxDimension)
      && width * height <= maxPixels;
  }

  async function encode(image, width, height, format, quality) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      const context = canvas.getContext('2d', { alpha: format !== 'image/jpeg' });
      if (!context) throw new Error(t('Image processing is unavailable.'));
      if (format === 'image/jpeg') {
        context.fillStyle = '#fff';
        context.fillRect(0, 0, width, height);
      }
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, width, height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, format, quality));
      if (!blob || blob.type !== format) throw new Error(t('This webview cannot encode the selected format.'));
      return blob;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  function mount(root, { signal, close }, files, path, sourceFormat, settings, t) {
    const html = (message) => t(message).replace(/[&<>"']/g, (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
    root.innerHTML = `
      <p data-source></p>
      <fieldset disabled style="border:0;padding:0;margin:0;display:grid;gap:.6em">
        ${imageEditControls(html)}
        <label>${html('Width (px)')} <input name="width" type="number" min="1" max="8192" step="1" required></label>
        <label>${html('Height (px)')} <input name="height" type="number" min="1" max="8192" step="1" required></label>
        <label><input name="lock" type="checkbox" checked> ${html('Keep aspect ratio')}</label>
        <label>${html('Format')} <select name="format"><option value="image/png">${html('PNG')}</option>
          <option value="image/jpeg">${html('JPEG')}</option><option value="image/webp">${html('WebP')}</option></select></label>
        <label data-quality>${html('Quality')} <input name="quality" type="range" min="1" max="100" value="85">
          <output>85%</output></label>
        <div><button type="button" data-preview>${html('Preview output')}</button></div>
      </fieldset>
      <img alt="${html('Encoded image preview')}" hidden style="max-width:100%;max-height:30vh;object-fit:contain">
      <p data-status role="status"></p>
      <p>${html('Re-encoding can remove metadata. JPEG fills transparent areas with white. Redaction removes the covered pixels from the saved image. Saving a copy leaves the original intact. Replacing changes every link to the original, but backups and version history may still contain it.')}</p>
      <div style="display:flex;flex-wrap:wrap;gap:.5em">
        <button type="button" data-copy disabled>${html('Save as copy')}</button>
        <button type="button" data-replace disabled>${html('Replace original')}</button>
        <button type="button" data-close>${html('Close')}</button>
      </div>
      <label data-replace-option hidden><input type="checkbox" name="replace" disabled> ${html('Allow replacing the original')}</label>`;
    const get = (selector) => root.querySelector(selector);
    const controls = get('fieldset');
    const width = get('[name=width]');
    const height = get('[name=height]');
    const lock = get('[name=lock]');
    lock.checked = settings?.['lock-aspect-ratio'] !== false;
    const format = get('[name=format]');
    const quality = get('[name=quality]');
    const preferredFormat = `image/${String(settings?.['optimizer-format']).toLowerCase()}`;
    const preferredQuality = /^([1-9][0-9]?|100)%$/.exec(settings?.['optimizer-quality'])?.[1];
    const preview = get('img');
    const status = get('[data-status]');
    const copy = get('[data-copy]');
    const replace = get('[data-replace]');
    const allowReplace = get('[name=replace]');
    const dismiss = get('[data-close]');
    replace.hidden = !files.replace;
    let source, sourceUrl, previewUrl, output;
    const image = new Image();
    const editor = imageEditor(root, image, settings, (dimensionsChanged) => {
      if (dimensionsChanged) {
        width.value = editor.canvas.width;
        height.value = editor.canvas.height;
      }
      updateControls();
    }, t);
    const size = (bytes) => `${(bytes / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} KiB`;

    function buttons() {
      copy.disabled = !output;
      const canReplace = Boolean(files.replace && output?.type === sourceFormat);
      get('[data-replace-option]').hidden = !canReplace;
      allowReplace.disabled = !canReplace;
      replace.disabled = !canReplace || !allowReplace.checked;
    }

    function clearPreview() {
      output = undefined;
      preview.hidden = true;
      preview.removeAttribute('src');
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = undefined;
      allowReplace.checked = false;
      buttons();
    }

    function updateControls(event) {
      const target = event?.target;
      if (lock.checked && target === width) {
        height.value = width.value ? Math.max(1, Math.round(width.valueAsNumber * editor.canvas.height / editor.canvas.width)) : '';
      }
      if (lock.checked && (target === height || target === lock)) {
        width.value = height.value ? Math.max(1, Math.round(height.valueAsNumber * editor.canvas.width / editor.canvas.height)) : '';
      }
      get('[data-quality]').hidden = quality.disabled = format.value === 'image/png';
      get('output').textContent = `${quality.value}%`;
      clearPreview();
      get('[data-preview]').disabled = editor.pending;
      status.textContent = editor.pending ? t('Apply or clear the selection before previewing.') : t('Preview the output before saving.');
    }

    controls.addEventListener('input', updateControls);
    allowReplace.onchange = buttons;
    dismiss.onclick = () => close();
    get('[data-preview]').onclick = async () => {
      const w = width.valueAsNumber;
      const h = height.valueAsNumber;
      if (!validSize(w, h)) {
        status.textContent = t('Enter whole-number dimensions up to 8,192 pixels per side and 32 megapixels total.');
        return;
      }
      clearPreview();
      controls.disabled = true;
      status.textContent = t('Encoding preview…');
      try {
        const blob = await encode(editor.canvas, w, h, format.value, quality.valueAsNumber / 100);
        signal.throwIfAborted();
        output = blob;
        previewUrl = URL.createObjectURL(blob);
        preview.src = previewUrl;
        preview.hidden = false;
        status.textContent = `${w} × ${h} · ${size(source.size)} → ${size(blob.size)}`
          + (blob.size > source.size ? ' (larger than original)' : '');
        buttons();
      } catch (error) {
        if (!signal.aborted) status.textContent = error?.message ?? String(error);
      } finally {
        if (!signal.aborted) controls.disabled = false;
      }
    };

    async function save(inPlace) {
      if (controls.disabled || !output || (inPlace && replace.disabled)) return;
      const blob = output;
      controls.disabled = copy.disabled = replace.disabled = dismiss.disabled = allowReplace.disabled = true;
      status.textContent = t('Saving…');
      try {
        signal.throwIfAborted();
        if (inPlace) {
          await files.replace(source, blob, signal);
          if (!signal.aborted) status.textContent = t('Replaced {path}.', { path });
        } else {
          const slash = path.lastIndexOf('/');
          const folder = slash < 0 ? '' : path.slice(0, slash);
          const stem = path.slice(slash + 1, path.lastIndexOf('.'));
          const result = await files.importFile(folder, new File([blob], `${stem}-edited.${formats[blob.type]}`, { type: blob.type }));
          if (!signal.aborted) status.textContent = t('Saved {path}.', { path: result });
        }
        output = undefined;
      } catch (error) {
        if (!signal.aborted) status.textContent = error?.message ?? String(error);
      } finally {
        if (!signal.aborted) {
          controls.disabled = !output;
          dismiss.disabled = false;
          buttons();
        }
      }
    }

    copy.onclick = () => void save(false);
    replace.onclick = () => void save(true);
    status.textContent = t('Loading image…');
    void (async () => {
      try {
        source = await files.stat(path);
        if (source.size > maxBytes) throw new Error(t('Choose an image no larger than 32 MiB.'));
        const bytes = await files.read(source, maxBytes, signal);
        signal.throwIfAborted();
        checkSource(bytes, sourceFormat);
        sourceUrl = URL.createObjectURL(new Blob([bytes], { type: sourceFormat }));
        image.src = sourceUrl;
        await image.decode();
        signal.throwIfAborted();
        const { naturalWidth, naturalHeight } = image;
        if (!validSize(naturalWidth, naturalHeight)) throw new Error(t('Choose an image up to 8,192 pixels per side and 32 megapixels total.'));
        get('[data-source]').textContent = `${path} · ${naturalWidth} × ${naturalHeight} · ${size(source.size)}`;
        format.value = Object.hasOwn(formats, preferredFormat) ? preferredFormat : sourceFormat;
        if (preferredQuality) quality.value = preferredQuality;
        editor.restore();
        controls.disabled = false;
      } catch (error) {
        if (!signal.aborted) status.textContent = error?.message ?? String(error);
      }
    })();

    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      image.removeAttribute('src');
      editor.releaseCanvas();
      clearPreview();
    };
  }

  function activate(api) {
    const files = api.projectFiles;
    if (!files) return;
    const menus = ['attachment', 'tab'].map((surface) => api.menus.register(`optimize-${surface}`, surface, ({ path, kind }) => {
      const format = kind === 'attachment' && path && formatOf(path);
      if (!format) return [];
      return [{
        label: t('Edit image…'),
        run: async () => { await api.dialogs.open({
          title: t('Edit image'),
          mount: (root, context) => mount(root, context, files, path, format, api.settings, t),
        }); },
      }];
    }));
    return () => menus.forEach((dispose) => dispose());
  }

  return { activate };
})();
