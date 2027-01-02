import { getDocument, PDFWorker } from 'pdfjs-dist';
import { PDFDocument, degrees } from 'pdf-lib';
import { t } from './src/translate.js';

export { t };

const pdf = path => /\.pdf$/i.test(path);
const colors = { Red: '#dc2626', Blue: '#2563eb', Green: '#15803d', Black: '#000000' };
const png = (canvas, t) => new Promise((resolve, reject) => canvas.toBlob(blob =>
  blob ? resolve(blob) : reject(new Error(t('Could not encode page.'))), 'image/png'));

// Coordinates belong to the original upright page, independent of preview size and rotation.
function paint(canvas, page, marks) {
  const c = canvas.getContext('2d');
  const odd = page.turn % 2;
  const w = odd ? canvas.height : canvas.width;
  const h = odd ? canvas.width : canvas.height;
  c.save();
  c.translate(canvas.width / 2, canvas.height / 2);
  c.rotate(page.turn * Math.PI / 2);
  c.translate(-w / 2, -h / 2);
  c.scale(w / 1000, w / 1000);
  c.lineCap = c.lineJoin = 'round';
  for (const m of marks) {
    const points = m.points.map(([x,y]) => [x * 1000, y * 1000 * h / w]);
    const [x,y] = points[0], [u,v] = points.at(-1);
    c.lineWidth = m.width;
    c.fillStyle = c.strokeStyle = m.color;
    switch (m.tool) {
      case 'Highlight':
        c.globalAlpha = 0.36;
        c.fillRect(x,y,u-x,v-y);
        c.globalAlpha = 1;
        break;
      case 'Redact':
        c.fillStyle = m.color === '#ffffff' ? '#fff' : '#000';
        c.fillRect(Math.min(x,u)-1, Math.min(y,v)-1, Math.abs(u-x)+2, Math.abs(v-y)+2);
        break;
      case 'Stamp':
      case 'Text':
        c.font = `bold ${18 + m.width * 2}px sans-serif`;
        c.fillText(m.text,x,y);
        if (m.tool === 'Stamp') c.strokeRect(x-5,y-20-m.width*2,c.measureText(m.text).width+10,28+m.width*2);
        break;
      case 'Arrow':
      case 'Ink':
        c.beginPath();
        c.moveTo(x,y);
        for (const point of points) c.lineTo(...point);
        if (m.tool === 'Arrow') {
          const angle = Math.atan2(v-y,u-x);
          for (const a of [angle-.45,angle+.45]) {
            c.moveTo(u,v);
            c.lineTo(u-(14+m.width)*Math.cos(a),v-(14+m.width)*Math.sin(a));
          }
        }
        c.stroke();
    }
  }
  c.restore();
}

function mount(root, { signal }, api, path) {
  const files = api.projectFiles, settings = api.settings ?? {};
  const folder = path.slice(0, path.lastIndexOf('/') + 1).replace(/\/$/, '');
  const name = path.split('/').pop();
  const sidecar = `${path}.markup.json`;
  const sources = new Map();
  const previews = new WeakMap();
  let pages = [], index = 0, draft, base, manifest, worker, port, url;
  function el(parent, tag, label = '') {
    const node = root.ownerDocument.createElement(tag);
    node.textContent = label;
    parent.append(node);
    return node;
  }
  const panel = el(root,'div');
  panel.style.cssText = 'display:grid;gap:8px;max-height:76vh;overflow:auto';
  const status = el(panel,'output');
  async function run(action) {
    if (panel.inert || signal.aborted) return;
    panel.inert = true;
    status.textContent = t('Working…');
    try { status.textContent = (await action()) || ''; }
    catch (error) { status.textContent = error.message; }
    finally { panel.inert = false; }
  }
  function row() {
    const bar = el(panel,'div');
    bar.style.cssText = 'display:flex;align-items:center;gap:5px;flex-wrap:wrap';
    return bar;
  }
  function button(parent,label,action) {
    const b = el(parent,'button',label);
    b.type = 'button';
    b.onclick = () => run(action);
    return b;
  }
  const tools = row();
  function select(label,values) {
    const field = el(tools,'select');
    field.setAttribute('aria-label',label);
    for (const [value, text] of values) el(field,'option',text).value = value;
    return field;
  }
  const toolLabels = {
    Ink: t('Ink'),
    Arrow: t('Arrow'),
    Highlight: t('Highlight'),
    Stamp: t('Stamp'),
    Text: t('Text'),
    Redact: t('Redact'),
    Move: t('Move'),
  };
  const tool = select(t('Tool'), Object.entries(toolLabels));
  const color = el(tools,'input');
  color.type = 'color';
  color.title = t('Color');
  color.value = colors[settings['markup-color']] ?? colors.Red;
  const width = select(t('Stroke width'), ['1','3','6','10'].map(value => [value, value]));
  width.value = settings['markup-width'] ?? '3';
  const text = el(tools,'input');
  text.placeholder = t('Text or stamp');
  text.maxLength = 200;
  text.size = 16;
  tool.onchange = () => {
    if (tool.value === 'Stamp' && !text.value) text.value = t('Approved');
    if (tool.value === 'Highlight') color.value = '#ffdd00';
  };
  const nav = row();
  const strip = el(panel,'div');
  strip.style.cssText = 'display:flex;gap:4px;overflow:auto';
  const canvas = el(panel,'canvas');
  canvas.style.cssText = 'width:100%;height:auto;touch-action:none;cursor:crosshair';
  const summary = el(panel,'details');
  summary.open = true;
  const actions = row();
  const current = () => pages[index];

  async function load(file, expected) {
    if (sources.has(file)) return sources.get(file);
    const bytes = await files.read(await files.stat(file), 100*1024*1024, signal);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
    if (expected && expected !== hash) throw new Error(t('Source changed. Restore the original attachment before loading markup.'));
    const source = { hash, bytes, count: 1 };
    if (pdf(file)) {
      if (!worker) {
        url = URL.createObjectURL(new Blob([PDF_WORKER], { type:'text/javascript' }));
        port = new Worker(url,{type:'module'});
        worker = PDFWorker.create({port});
      }
      const task = getDocument({data:bytes.slice(), worker, isEvalSupported:false, useWasm:false});
      task.onPassword = update => update(new Error(t('Password-protected PDFs are not supported.')));
      source.doc = await task.promise;
      source.count = source.doc.numPages;
    } else {
      source.image = await createImageBitmap(new Blob([bytes]));
    }
    sources.set(file,source);
    return source;
  }
  async function append(file) {
    const source = await load(file);
    for (let n=1; n<=source.count; n++) pages.push({file,n,turn:0,marks:[]});
  }
  async function render(page, targetWidth, scale = 1) {
    signal.throwIfAborted();
    const {doc,image} = sources.get(page.file);
    const p = await doc?.getPage(page.n);
    const rotation = ((p?.rotate ?? 0) + 90 * page.turn) % 360;
    const size = p?.getViewport({scale:1,rotation}) ?? image;
    if (targetWidth) scale = Math.min(targetWidth / size.width, 4096 / size.height);
    const out = document.createElement('canvas');
    if (Math.max(size.width,size.height)*scale > 8192 || size.width*size.height*scale**2 > 32000000)
      throw new Error(t('Page too large. Reduce the export resolution.'));
    out.width = Math.ceil(size.width*scale);
    out.height = Math.ceil(size.height*scale);
    const ctx = out.getContext('2d');
    if (p) {
      await p.render({canvasContext:ctx, viewport:p.getViewport({scale,rotation})}).promise;
      p.cleanup();
    } else ctx.drawImage(image,0,0,out.width,out.height);
    return {out,size};
  }
  function draw() {
    const c = canvas.getContext('2d');
    c.clearRect(0,0,canvas.width,canvas.height);
    c.drawImage(base,0,0);
    paint(canvas,current(),draft?.mark ? [...current().marks,draft.mark] : current().marks);
  }
  function list() {
    summary.replaceChildren();
    el(summary,'summary',t('Annotation summary'));
    pages.forEach((page,i) => page.marks.forEach((m,j) => {
      const line = el(summary,'div');
      button(line,`${i+1} · ${toolLabels[m.tool]} ${m.text}`,async () => {
        index = i;
        tool.value = m.tool;
        text.value = m.text;
        width.value = m.width;
        color.value = m.color;
        await show();
      });
      button(line,t('Apply style and text'),() => {
        if (m.tool !== 'Redact') m.color = color.value;
        m.width = Number(width.value);
        if (['Stamp','Text'].includes(m.tool) && text.value.trim()) m.text = text.value.trim();
        draw(); list();
      });
      button(line,t('Delete'),() => { page.marks.splice(j,1); draw(); list(); });
    }));
  }
  async function show() {
    base = null;
    draft = null;
    canvas.width = 0;
    base = (await render(current(),1300)).out;
    canvas.width = base.width;
    canvas.height = base.height;
    draw(); list();
    [...strip.children].forEach((b,i) => b.style.border = i === index ? '2px solid currentColor' : '');
    strip.children[index]?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  async function thumbnails() {
    strip.replaceChildren();
    for (const [i,page] of pages.entries()) {
      const b = button(strip,String(i+1),() => { index = i; return show(); });
      b.title = `${page.file} · ${page.n}`;
      const out = previews.get(page) ?? (await render(page,62)).out;
      previews.set(page,out);
      out.style.maxHeight = '96px';
      b.append(out);
    }
    await show();
  }
  function point(e) {
    const r = canvas.getBoundingClientRect();
    const clamp = n => Math.max(0,Math.min(1,n));
    let x = clamp((e.clientX-r.left)/r.width), y = clamp((e.clientY-r.top)/r.height);
    for (let i=0; i<current().turn; i++) [x,y] = [y,1-x];
    return [x,y];
  }
  canvas.onpointerdown = e => {
    if (!base || draft || e.button !== 0) return;
    const start = point(e), kind = tool.value;
    const label = ['Text','Stamp'].includes(kind);
    if (label && !text.value.trim()) { text.focus(); return; }
    if (kind === 'Move') {
      const selected = current().marks.slice().reverse().find(m => {
        const xs = m.points.map(p=>p[0]), ys = m.points.map(p=>p[1]);
        return start[0]>=Math.min(...xs)-.03 && start[0]<=Math.max(...xs)+.03 &&
          start[1]>=Math.min(...ys)-.03 && start[1]<=Math.max(...ys)+.03;
      });
      if (!selected) return;
      draft = { selected, original:selected.points, start };
    } else {
      const fill = settings['redaction-color'] === 'White' ? '#ffffff' : '#000000';
      draft = {mark:{tool:kind, color:kind==='Redact'?fill:color.value, width:Number(width.value),
        text:label ? text.value.trim() : '', points:[start,start]}};
    }
    draft.id = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    draw();
  };
  canvas.onpointermove = e => {
    if (!draft || e.pointerId !== draft.id) return;
    const p = point(e), {mark,selected,original,start} = draft;
    if (selected) selected.points = original.map(([x,y])=>[x+p[0]-start[0],y+p[1]-start[1]]);
    else if (mark.tool==='Ink') mark.points.push(p);
    else mark.points[1] = p;
    draw();
  };
  canvas.onpointerup = canvas.onpointercancel = e => {
    if (!draft || draft.id !== e.pointerId) return;
    if (e.type === 'pointercancel') {
      if (draft.selected) draft.selected.points = draft.original;
    } else {
      canvas.onpointermove(e);
      if (draft.mark) current().marks.push(draft.mark);
    }
    draft = null;
    draw(); list();
  };

  async function save() {
    const hashes = Object.fromEntries([...sources].map(([file,s])=>[file,s.hash]));
    const data = JSON.stringify({version:1,hashes,pages});
    const file = new File([data],`${name}.markup.json`,{type:'application/json'});
    if (file.size > 8*1024*1024) throw new Error(t('Markup exceeds 8 MiB.'));
    if (manifest) manifest = await files.replace(manifest,file,signal);
    else {
      const result = await files.importFile(folder,file);
      if (result !== sidecar) return result;
      manifest = await files.stat(result);
    }
    return sidecar;
  }
  async function output(selection) {
    const isPdf = pdf(path);
    const result = isPdf && await PDFDocument.create();
    // Copying even a different page can bring linked objects from a sensitive page.
    const flatten = selection !== pages || pages.some(p=>p.marks.some(m=>m.tool==='Redact'));
    let body;
    for (const page of selection) {
      signal.throwIfAborted();
      if (isPdf && !flatten && !page.marks.length) {
        const source = sources.get(page.file);
        source.original ??= await PDFDocument.load(source.bytes);
        const [copy] = await result.copyPages(source.original,[page.n-1]);
        copy.setRotation(degrees((copy.getRotation().angle+page.turn*90)%360));
        result.addPage(copy);
        continue;
      }
      const {out,size} = await render(page,0,isPdf ? parseInt(settings['markup-scale'] ?? '144')/72 : 1);
      paint(out,page,page.marks);
      body = await png(out,t);
      out.width = 0;
      if (isPdf) {
        const image = await result.embedPng(await body.arrayBuffer());
        result.addPage([size.width,size.height]).drawImage(image,{width:size.width,height:size.height});
      }
    }
    if (isPdf) body = await result.save();
    signal.throwIfAborted();
    const suffix = selection === pages ? 'marked' : `page-${index+1}`;
    return files.importFile(folder,new File([body],`${name.replace(/\.[^.]+$/,'')}-${suffix}.${isPdf?'pdf':'png'}`,
      {type:isPdf?'application/pdf':'image/png'}));
  }
  if (pdf(path)) {
    button(nav,t('Rotate ↻'),() => {
      previews.delete(current());
      current().turn = (current().turn+1)%4;
      return thumbnails();
    });
    for (const delta of [-1,1]) button(nav,delta<0?t('Move earlier'):t('Move later'),() => {
      if (!pages[index+delta]) return;
      const [page] = pages.splice(index,1);
      index += delta;
      pages.splice(index,0,page);
      return thumbnails();
    });
    const merge = el(nav,'input');
    merge.placeholder = t('Project PDF path');
    const options = el(nav,'datalist');
    options.id = crypto.randomUUID();
    merge.setAttribute('list',options.id);
    button(nav,t('Append PDF'),async () => {
      if (!pdf(merge.value)) throw new Error(t('Choose a PDF.'));
      const first = pages.length;
      await append(merge.value);
      index = first;
      await thumbnails();
    });
    button(actions,t('Extract current page'),()=>output([current()]));
  }
  button(actions,t('Save editable markup'),save);
  button(actions,t('Export copy'),()=>output(pages));
  el(panel,'small',t('Save keeps editable data beside the original. For redaction, share only the exported copy.'));
  for (const bar of [tools,nav,actions]) bar.style.display = 'none';
  run(async () => {
    manifest = (await files.list(folder,signal)).find(f=>f.path===sidecar);
    if (pdf(path)) {
      const options = nav.querySelector('datalist');
      for (const file of files.attachmentPaths?.() ?? []) if (pdf(file)) el(options,'option').value = file;
    }
    if (manifest) {
      const data = JSON.parse(new TextDecoder().decode(await files.read(manifest,8*1024*1024,signal)));
      if (data.version !== 1 || !data.pages?.length || !data.pages.some(p=>p.file===path)) throw new Error(t('Invalid markup.'));
      for (const page of data.pages) {
        if (!(pdf(path) ? pdf(page.file) : page.file===path) || !data.hashes[page.file] ||
            ![0,1,2,3].includes(page.turn) || !Array.isArray(page.marks)) throw new Error(t('Invalid markup.'));
        const source = await load(page.file,data.hashes[page.file]);
        if (!Number.isInteger(page.n) || page.n < 1 || page.n > source.count ||
            page.marks.some(m => !['Ink','Arrow','Stamp','Text','Highlight','Redact'].includes(m.tool) ||
              ![1,3,6,10].includes(m.width) || !/^#[\da-f]{6}$/i.test(m.color) ||
              typeof m.text !== 'string' || !m.points?.length ||
              !m.points.every(p => Array.isArray(p) && p.length===2 && p.every(Number.isFinite))))
          throw new Error(t('Invalid markup.'));
      }
      pages = data.pages;
    } else await append(path);
    if (pdf(path)) await thumbnails();
    else await show();
    for (const bar of [tools,nav,actions]) bar.style.display = 'flex';
  });
  return () => {
    for (const s of sources.values()) { s.doc?.destroy(); s.image?.close(); }
    worker?.destroy();
    port?.terminate();
    if (url) URL.revokeObjectURL(url);
  };
}

export function activate(api) {
  if (!api.projectFiles) return;
  const dispose = ['attachment','tab'].map(surface => api.menus.register(`markup-${surface}`,surface,({kind,path}) => {
    if (kind !== 'attachment' || !/\.(pdf|png|jpe?g|webp)$/i.test(path)) return [];
    const label = t('Mark up attachment…');
    return [{ label, run:async () => { await api.dialogs.open({title:label,mount:(root,ctx)=>mount(root,ctx,api,path)}); } }];
  }));
  return () => dispose.forEach(fn=>fn());
}
