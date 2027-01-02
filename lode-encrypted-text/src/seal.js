import { argon2id } from 'hash-wasm';
import { Encrypter, Decrypter } from 'age-encryption';

const utf8 = new TextEncoder();
const random = size => crypto.getRandomValues(new Uint8Array(size));
function encode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
export const generateKey = () => encode(random(32));

async function keyFor(mode, secret, salt) {
  let bytes;
  if (mode === 'key') {
    bytes = decode(secret.trim());
    if (bytes.length !== 32) throw Error('Invalid key');
  } else {
    if (mode !== 'standard' && mode !== 'high') throw Error('Unknown profile');
    bytes = await argon2id({
      password: utf8.encode(secret), salt, parallelism: 1, hashLength: 32,
      memorySize: mode === 'high' ? 131072 : 65536,
      iterations: mode === 'high' ? 4 : 3, outputType: 'binary',
    });
  }
  try {
    return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } finally { bytes.fill(0); }
}

const header = (id, mode) => `lode:encrypted:v1:${id}:${mode}`;
const params = (id, mode, iv) => ({
  name: 'AES-GCM', iv, additionalData: utf8.encode(header(id, mode)),
});
const refs = /🔒 \[([^\[\]\r\n]+)\]<!--\s*lode:ref:([a-f0-9]{32})\s*-->/g;
const entries = /<!--\s*lode:encrypted:v1:([a-f0-9]{32}):(standard|high|key|age):([A-Za-z0-9+/=\s]+)-->/g;
const change = (from, to, insert) => ({ from, to, insert });

export function target({markdown, ranges}) {
  if (ranges.length !== 1) return null;
  const {anchor, head} = ranges[0];
  const from = Math.min(anchor, head), to = Math.max(anchor, head);
  if (!Number.isInteger(anchor) || !Number.isInteger(head) || from < 0 || to > markdown.length) return null;
  const splitsPair = i => /[\uD800-\uDBFF]/.test(markdown[i-1]) && /[\uDC00-\uDFFF]/.test(markdown[i]);
  if (splitsPair(from) || splitsPair(to)) return null;
  const overlaps = m => from === to
    ? from >= m.index && from <= m.index + m[0].length
    : from < m.index + m[0].length && to > m.index;
  const markers = [...markdown.matchAll(refs)];
  const hits = markers.filter(overlaps);
  // At a shared boundary the cursor is on the next lock.
  if (from === to && hits.length === 2 && hits[1].index === from) hits.shift();
  // Guard even unknown versions and truncated comments against partial edits.
  const reserved = [...markdown.matchAll(/<!--\s*lode:(?:ref|encrypted):[\s\S]*?(?:-->|$)/g)];
  if (!hits.length) {
    if (reserved.some(overlaps)) return null;
    const text = markdown.slice(from, to);
    return text && !text.includes('lode:ref:') && !text.includes('lode:encrypted:')
      ? {from, to, text, end: markdown.length} : null;
  }
  const [ref] = hits, id = ref[2];
  if (from < ref.index || to > ref.index + ref[0].length) return null;
  const matches = [...markdown.matchAll(entries)].filter(m => m[1] === id);
  if (hits.length !== 1 || matches.length !== 1 ||
      reserved.filter(m => m[0].includes(`lode:ref:${id}`)).length !== 1 ||
      reserved.filter(m => /^<!--\s*lode:encrypted:/.test(m[0]) &&
        m[0].includes(`:${id}:`)).length !== 1)
    return null;
  const [entry] = matches;
  const end = entry.index + entry[0].length;
  const separator = /\r?\n\r?\n$/.exec(markdown.slice(Math.max(0, entry.index - 4), entry.index));
  const gap = separator && entry.index > ref.index && /^(?:$|\r?\n(?:$|\r?\n))/.test(markdown.slice(end))
    ? separator[0].length : 0;
  return {id, ref, entry, gap, mode: entry[2]};
}

export function ageWriter(keys) {
  if (!Array.isArray(keys) || !keys.length) throw Error('Missing recipients');
  const writer = new Encrypter();
  for (const key of new Set(keys)) {
    if (!key.startsWith('age1')) throw Error('Expected an age public key');
    writer.addRecipient(key);
  }
  if (new Set(keys.map(key => key.length > 62)).size !== 1) throw Error('Mixed profiles');
  return writer;
}

async function symmetric(id, mode, secret, text) {
  const salt = random(16), iv = random(12);
  const key = await keyFor(mode, secret, salt);
  const cipher = await crypto.subtle.encrypt(params(id, mode, iv), key, utf8.encode(text));
  const data = new Uint8Array(28 + cipher.byteLength);
  data.set(salt);
  data.set(iv, 16);
  data.set(new Uint8Array(cipher), 28);
  return data;
}

export async function seal(item, mode, secret, label, text = item.text) {
  const id = item.id ?? crypto.randomUUID().replaceAll('-', '');
  const data = mode === 'age'
    ? await ageWriter(secret).encrypt(`${header(id, mode)}\n${text}`)
    : await symmetric(id, mode, secret, text);
  const footer = `<!-- ${header(id, mode)}:${encode(data)} -->`;
  if (item.id) return [replace(item.entry, footer)];
  const marker = `🔒 [${label}]<!-- lode:ref:${id} -->`;
  if (item.to === item.end) return [change(item.from, item.to, `${marker}\n\n${footer}`)];
  return [change(item.from, item.to, marker), change(item.end, item.end, `\n\n${footer}`)];
}

export async function reveal({id, mode, entry}, secret) {
  const data = decode(entry[3]);
  if (mode === 'age') {
    const reader = new Decrypter();
    reader.addIdentity(secret.trim());
    const message = await reader.decrypt(data, 'text');
    const prefix = `${header(id, mode)}\n`;
    if (!message.startsWith(prefix)) throw Error('Reference mismatch');
    return message.slice(prefix.length);
  }
  const key = await keyFor(mode, secret, data.slice(0, 16));
  const clear = await crypto.subtle.decrypt(params(id, mode, data.slice(16, 28)), key, data.slice(28));
  return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(clear);
}

const replace = (match, insert) => change(match.index, match.index + match[0].length, insert);
export function remove({ref, entry, gap}, text) {
  const deletion = replace(entry, '');
  deletion.from -= gap;
  return [replace(ref, text), deletion].sort((a,b) => a.from - b.from);
}
