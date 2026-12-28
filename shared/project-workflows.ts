export const fileName = (path: string) => path.split('/').at(-1) ?? path;
export const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const isMarkdown = (path: string) => /\.md$/i.test(path);

export function newNotePath(input: string, folder = '') {
  const name = input.trim().replace(/\.md$/i, '').trim();
  if (!validName(name)) throw new Error('Enter a file name that works on Windows, macOS, and Linux.');
  return `${folder ? `${folder}/` : ''}${name}.md`;
}

function validName(name: string) {
  return name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^\./.test(name) && !isReservedFileName(name);
}

export function isReservedFileName(name: string) {
  return /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9Â¹Â²Â³]|LPT[1-9Â¹Â²Â³]) *(?:\.|$)/i.test(name);
}

export function newFolderPath(input: string, parent = '') {
  const name = input.trim();
  if (!validName(name)) throw new Error('Enter a folder name that works on Windows, macOS, and Linux.');
  return parent ? `${parent}/${name}` : name;
}

export function attachmentName(input: string) {
  const name = fileName(input.replaceAll('\\', '/')).replace(/[<>:"|?*\x00-\x1f]/g, '_').trim().replace(/^[. ]+|[. ]+$/g, '') || 'Attachment';
  const [, stem = name, extension = ''] = /^(.*?)(\.[a-z0-9]{1,15})$/i.exec(name) ?? [];
  const candidate = Array.from(stem).slice(0, 145).join('');
  // Leave room in a 255-byte file name for the extension and duplicate suffix.
  const { read } = new TextEncoder().encodeInto(candidate, new Uint8Array(240 - extension.length));
  const shortened = candidate.slice(0, read).replace(/[. ]+$/g, '') + extension;
  return isReservedFileName(shortened) ? '_' + shortened : shortened;
}

export function portableFolder(input: string, optional = true) {
  const folder = input.trim();
  if (!folder && optional) return '';
  if (!folder || folder.length > 240) throw new Error('Enter a project-relative folder.');
  const parts = folder.split('/');
  if (/^lode trash$/iu.test(parts[0]) || parts.some((part) => !part || part !== part.trim() || newFolderPath(part) !== part)) {
    throw new Error('Choose a regular project folder outside Lode Trash.');
  }
  return folder;
}

export function pollWatchedFolder(scan: () => Promise<void>, interval = 6000) {
  const timer = setInterval(() => { void scan(); }, interval);
  void scan();
  return () => clearInterval(timer);
}

export const isSettledFileName = (path: string) => !/\.(?:tmp|part|partial|crdownload|download)$/iu.test(path);
