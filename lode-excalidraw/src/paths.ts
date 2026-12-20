import { isDrawing, isDrawingNote } from './scene.ts';

function relativePath(folder: string, name: string) {
  const parts = folder ? folder.split('/') : [];
  for (const part of name.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return '';
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}

const pathKey = (path: string) => path.normalize('NFC').toLowerCase();
export const basename = (path: string) => path.split('/').at(-1) ?? path;
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

export function embedLink(path: string) {
  if (!/[#|\[\]\r\n]/.test(path) && path.trim() === path) return `![[/${path}]]`;
  const target = path.split('/').map((part) => encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29')).join('/');
  return `![](/${target})`;
}

export function fileTarget(target: string, wiki: boolean) {
  const path = target.split('#', 1)[0].trim();
  let name: string;
  try { name = wiki ? path : decodeURIComponent(path); } catch { return; }
  if (name.startsWith('//') || /[\\:\0]/.test(name)) return;
  return name;
}

export function drawingTarget(target: string, wiki: boolean) {
  const path = fileTarget(target, wiki);
  if (path && isDrawing(path)) return path;
}

export function resolveProjectPath(paths: readonly string[], source: string, name: string, wiki: boolean, allowMarkdownSuffix = false) {
  const folder = folderOf(source);
  const root = relativePath('', name);
  const absolute = name.startsWith('/');
  const parentRelative = name.startsWith('../');
  const fromSource = relativePath(folder, name);
  const candidates = absolute ? [root] : !wiki || parentRelative ? [fromSource]
    : name.includes('/') ? [root, fromSource] : [fromSource, root];
  for (const candidate of candidates.filter(Boolean)) {
    for (const path of allowMarkdownSuffix && !isDrawingNote(candidate) ? [candidate, candidate + '.md'] : [candidate]) {
      if (paths.includes(path)) return path;
      const matches = paths.filter((entry) => pathKey(entry) === pathKey(path));
      if (matches.length === 1) return matches[0];
    }
  }
  if (!wiki || absolute || parentRelative || name.startsWith('./')) return;
  const suffix = '/' + pathKey(name);
  const matches = paths.filter((entry) => {
    const path = '/' + pathKey(entry);
    return path.endsWith(suffix) || (allowMarkdownSuffix && isDrawingNote(entry) && path.slice(0, -3).endsWith(suffix));
  });
  if (matches.length === 1) return matches[0];
}

export function resolveDrawing(paths: readonly string[], source: string, name: string, wiki: boolean) {
  return resolveProjectPath(paths, source, name, wiki, true);
}
