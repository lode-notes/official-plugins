import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readSync, readdirSync,
  realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

export const maxNoteBytes = 1024 * 1024;
const maxNotes = 10_000;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export const revision = (text) => createHash('sha256').update(text).digest('hex');

export class RequestError extends Error {
  constructor(status) {
    super(String(status));
    this.status = status;
  }
}

function visibleName(name) {
  return !name.startsWith('.') && !name.endsWith('.') &&
    !name.endsWith(' ') && !/[\\/:*?"<>|\x00-\x1f]/u.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(name);
}

function markdown(name) {
  return /\.md$/i.test(name);
}

function readNote(file) {
  const handle = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = fstatSync(handle);
    if (!info.isFile() || info.nlink !== 1) throw new RequestError(404);
    if (info.size > maxNoteBytes) throw new RequestError(413);
    const bytes = Buffer.allocUnsafe(info.size + 1);
    let size = 0;
    while (size < bytes.length) {
      const count = readSync(handle, bytes, size, bytes.length - size);
      if (!count) break;
      size += count;
    }
    if (size !== info.size) throw new RequestError(409);
    try {
      return { text: decoder.decode(bytes.subarray(0, size)), mode: info.mode };
    } catch {
      throw new RequestError(422);
    }
  } finally {
    closeSync(handle);
  }
}

export function openProject(folder, t) {
  const root = realpathSync(resolve(folder));
  if (!statSync(root).isDirectory() || dirname(root) === root) throw new Error(t('Expected a project folder.'));

  function pathFor(path) {
    if (typeof path !== 'string' || path.length > 1024 || !markdown(path)) throw new RequestError(400);
    const parts = path.split('/');
    if (parts.some((name) => !name || !visibleName(name))) throw new RequestError(400);
    let file = root;
    for (const [index, part] of parts.entries()) {
      file = join(file, part);
      const info = lstatSync(file, { throwIfNoEntry: false });
      if (!info || (index === parts.length - 1 ? !info.isFile() || info.nlink !== 1 : !info.isDirectory())) {
        throw new RequestError(404);
      }
    }
    if (relative(root, realpathSync(file)) !== parts.join(sep)) throw new RequestError(404);
    return file;
  }

  function read(path) {
    try {
      const { text } = readNote(pathFor(path));
      return { text, revision: revision(text) };
    } catch (error) {
      if (error.code === 'ENOENT') throw new RequestError(404);
      throw error;
    }
  }

  return {
    root,
    list() {
      if (realpathSync(root) !== root) throw new RequestError(404);
      const paths = [];
      const folders = [''];
      let scannedFolders = 0;
      while (folders.length) {
        const parent = folders.pop();
        const directory = join(root, parent);
        let entries;
        try {
          if (realpathSync(directory) !== directory) continue;
          entries = readdirSync(directory, { withFileTypes: true });
        } catch (error) {
          if (['ENOENT', 'ENOTDIR'].includes(error.code)) continue;
          throw error;
        }
        scannedFolders++;
        for (const entry of entries) {
          if (!visibleName(entry.name)) continue;
          const path = parent ? `${parent}/${entry.name}` : entry.name;
          if (path.length > 1024) continue;
          if (entry.isDirectory()) folders.push(path);
          if (entry.isFile() && markdown(entry.name)) paths.push(path);
          if (paths.length + folders.length + scannedFolders > maxNotes) throw new RequestError(413);
        }
      }
      return paths.sort();
    },
    read,
    write(path, base, text) {
      if (typeof text !== 'string' || !text.isWellFormed() ||
          typeof base !== 'string' || !/^[0-9a-f]{64}$/.test(base)) {
        throw new RequestError(400);
      }
      if (Buffer.byteLength(text) > maxNoteBytes) throw new RequestError(413);
      const next = revision(text);
      let draft;
      try {
        const current = read(path);
        if (current.revision === next) return { note: current };
        if (current.revision !== base) return { conflict: current };
        const file = pathFor(path);
        draft = mkdtempSync(join(dirname(file), '._lode-save-'));
        const incoming = join(draft, 'draft.md');
        const { mode } = readNote(file);
        writeFileSync(incoming, text, { flag: 'wx', mode: mode & 0o777, flush: true });
        const latest = read(path);
        if (latest.revision !== base) return { conflict: latest };
        renameSync(incoming, file);
        return { note: { text, revision: next } };
      } catch (error) {
        if (error.status === 404 || error.code === 'ENOENT') return { conflict: null };
        throw error;
      } finally {
        if (draft) rmSync(draft, { recursive: true, force: true });
      }
    },
  };
}
