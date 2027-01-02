import { t } from '../translate.js';
import { strFromU8, strToU8 } from 'fflate';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const values = Object.fromEntries([...alphabet].map((character, index) => [character, index]));

export function decodeBase64(input) {
  const text = input.replace(/\s/gu, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(text) || text.length % 4) throw new Error(t('Invalid attachment data.'));
  const size = (text.length * 3 / 4) - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0);
  const bytes = new Uint8Array(size);
  for (let index = 0, offset = 0; index < text.length; index += 4) {
    const first = values[text[index]], second = values[text[index + 1]];
    const third = values[text[index + 2]] ?? 0, fourth = values[text[index + 3]] ?? 0;
    bytes[offset++] = first << 2 | second >> 4;
    if (offset < size) bytes[offset++] = second << 4 | third >> 2;
    if (offset < size) bytes[offset++] = third << 6 | fourth;
  }
  return bytes;
}

export function encodeBase64(bytes) {
  const parts = [];
  for (let start = 0; start < bytes.length; start += 12288) {
    let output = '';
    for (let index = start; index < Math.min(start + 12288, bytes.length); index += 3) {
      const first = bytes[index], second = bytes[index + 1] ?? 0, third = bytes[index + 2] ?? 0;
      output += alphabet[first >> 2] + alphabet[(first & 3) << 4 | second >> 4]
        + (index + 1 < bytes.length ? alphabet[(second & 15) << 2 | third >> 6] : '=')
        + (index + 2 < bytes.length ? alphabet[third & 63] : '=');
    }
    parts.push(output);
  }
  return parts.join('');
}

export function decodeText(bytes) {
  const text = strFromU8(bytes);
  if (!equalBytes(bytes, strToU8(text))) throw new Error(t('Save text exports as UTF-8 and try again.'));
  return text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
}

export function equalBytes(first, second) {
  return first.length === second.length && first.every((byte, index) => byte === second[index]);
}

export const byteSize = (text) => strToU8(text.toWellFormed()).length;
