import { t as defaultTranslate } from './translate.js';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const sextets = new Map([...alphabet].map((value, index) => [value, index]));

// QuickJS hooks receive attachment bytes as base64 and do not expose browser encoders.
export function decodeBase64(data) {
  const bytes = new Uint8Array(data.length / 4 * 3);
  let length = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = sextets.get(data[i]);
    const b = sextets.get(data[i + 1]);
    const c = sextets.get(data[i + 2]);
    const d = sextets.get(data[i + 3]);
    bytes[length++] = (a << 2) | (b >> 4);
    if (c !== undefined) bytes[length++] = (b << 4) | (c >> 2);
    if (d !== undefined) bytes[length++] = (c << 6) | d;
  }
  const parts = [];
  for (let i = 0; i < length; i += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(i, Math.min(i + 8192, length))));
  }
  return parts.join('');
}

export function decodeUtf8(binary, t = defaultTranslate) {
  try {
    return binary.replace(/[\x80-\xff]+/g, (run) => decodeURIComponent(run.replace(/./g,
      (byte) => '%' + byte.charCodeAt(0).toString(16))));
  } catch {
    throw new Error(t('Save the Zotero CSL JSON export as UTF-8.'));
  }
}

export function utf8Bytes(text) {
  return encodeURIComponent(text).replace(/%([0-9A-F]{2})/g,
    (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

export function encodeBase64(bytes) {
  let encoded = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes.charCodeAt(i);
    const b = bytes.charCodeAt(i + 1);
    const c = bytes.charCodeAt(i + 2);
    encoded += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)]
      + (Number.isNaN(b) ? '=' : alphabet[((b & 15) << 2) | (c >> 6)])
      + (Number.isNaN(c) ? '=' : alphabet[c & 63]);
  }
  return encoded;
}
