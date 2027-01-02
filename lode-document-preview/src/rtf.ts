import { EMFJS, RTFJS, WMFJS } from 'rtf.js';
import { t } from './translate.js';

const tags = new Set(['div', 'span', 'br', 'img']);
const styles = [
  'font-family', 'font-size', 'font-style', 'font-weight', 'text-decoration',
  'color', 'background-color', 'vertical-align', 'text-align', 'margin-top',
  'margin-bottom', 'min-height',
];

function copyContent(node: Node, parent: HTMLElement) {
  if (node.nodeType === Node.TEXT_NODE) {
    parent.append(document.createTextNode(node.textContent ?? ''));
    return;
  }
  if (!(node instanceof HTMLElement) || !tags.has(node.localName)) return;
  const copy = document.createElement(node.localName);
  if (copy instanceof HTMLImageElement) {
    const src = node.getAttribute('src') ?? '';
    if (!/^data:image\/(?:png|jpeg);base64,/.test(src)) return;
    copy.src = src;
    copy.alt = t('Embedded image');
    copy.decoding = 'async';
  }
  for (const property of styles) {
    const value = node.style.getPropertyValue(property);
    if (value) copy.style.setProperty(property, value);
  }
  for (const child of node.childNodes) copyContent(child, copy);
  parent.append(copy);
}

export async function renderRtf(bytes: Uint8Array) {
  RTFJS.loggingEnabled(false);
  EMFJS.loggingEnabled(false);
  WMFJS.loggingEnabled(false);

  // Keep the original bytes for RTF's code pages and binary image data.
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const buffer = new Uint8Array(bom ? bytes.subarray(3) : bytes).buffer;
  const rtf = new RTFJS.Document(buffer, {
    onHyperlink() {
      const label = document.createElement('span');
      label.style.textDecoration = 'underline';
      return { element: label, content: label };
    },
  });
  const elements = await rtf.render();
  const page = document.createElement('article');
  page.className = 'lode-document-preview-paper';
  // Only formatting and embedded raster images belong in the app DOM.
  for (const element of elements) copyContent(element, page);
  return page;
}
