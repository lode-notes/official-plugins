import { t } from '../translate.js';
import { byteSize } from './encoding.js';

export const nameOf = (path) => path.split('/').at(-1);
export const parentOf = (path) => path.split('/').slice(0, -1).join('/');
export const stemOf = (path) => nameOf(path).replace(/\.[^.]+$/u, '');

const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu;
const unsafe = /[<>:"\\|?*\p{Cc}]/u;

export function projectPath(value) {
  const path = String(value ?? '').trim().replace(/\/$/u, '');
  if (!path || path.length > 400 || byteSize(path) > 1024 || unsafe.test(path) || path.split('/').some((part) =>
    !part || part.startsWith('.') || /[. ]$/u.test(part) || reserved.test(part))) {
    throw new Error(t('Use a project-relative path, for example Exports/Notes.zip.'));
  }
  return path;
}

export function portableName(value, fallback = 'Untitled') {
  const clean = String(value ?? '').normalize('NFC').replace(/[<>:"/\\|?*\p{Cc}]/gu, '-')
    .trim().replace(/^\.+/u, '').slice(0, 100).toWellFormed().replace(/[. ]+$/u, '');
  return reserved.test(clean) ? '_' + clean : clean || fallback;
}

export function encodedPath(path) {
  return path.split('/').map((part) => encodeURIComponent(part).replace(/[()]/gu, (char) => char === '(' ? '%28' : '%29')).join('/');
}

export function relativePath(from, to) {
  const parent = parentOf(from).split('/').filter(Boolean);
  const target = to.split('/');
  while (parent.length && parent[0] === target[0]) {
    parent.shift();
    target.shift();
  }
  return [...parent.map(() => '..'), ...target].join('/');
}

export function uniquePath(path, used) {
  const folder = parentOf(path);
  const name = nameOf(path);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const suffix = dot > 0 ? name.slice(dot) : '';
  let result = path;
  for (let copy = 2; used.has(result.normalize('NFC').toLowerCase()); copy++) {
    result = [folder, stem + ' (' + copy + ')' + suffix].filter(Boolean).join('/');
  }
  used.add(result.normalize('NFC').toLowerCase());
  return result;
}
