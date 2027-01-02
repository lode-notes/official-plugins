import { translator } from './translate.js';
import { cslBibliography, libraryLimit, libraryPath, markdownBibliography, parseLibrary } from './library.js';
import { resolveCitations } from './citations.js';
import { decodeBase64, decodeUtf8, encodeBase64, utf8Bytes } from './encoding.js';

const chunkSize = 128 * 1024;
const noticeLimit = 300;

function noticeText(message, limit = noticeLimit) {
  let text = '';
  let size = 0;
  for (const character of message.toWellFormed()) {
    size += utf8Bytes(character).length;
    if (size > limit) break;
    text += character;
  }
  return text;
}

async function readLibrary(attachments, path, t) {
  let chunk;
  try {
    chunk = await attachments.readChunk(path, 0, chunkSize);
  } catch (error) {
    throw new Error(t('Could not read “{path}”. Check the project path and attachment read access. {reason}', { path, reason: error.message }));
  }
  if (chunk.size > libraryLimit) throw new Error(t('Choose a Zotero collection with a CSL JSON export of 2 MiB or less.'));
  const chunks = [decodeBase64(chunk.data)];
  while (chunk.nextOffset !== null) {
    chunk = await attachments.readChunk(path, chunk.nextOffset, chunkSize, chunk.version);
    chunks.push(decodeBase64(chunk.data));
  }
  return parseLibrary(decodeUtf8(chunks.join(''), t), t);
}

async function outputPath(files, note, extension, t) {
  const stem = note.replace(/\.(?:md|markdown)$/iu, '') + '.bibliography';
  for (let copy = 1; copy <= 20; copy++) {
    const path = stem + (copy === 1 ? '' : ` (${copy})`) + extension;
    if (!await files.stat(path)) return path;
  }
  throw new Error(t('Move or rename a previous bibliography export to make room for a new copy.'));
}

async function exportBibliography(context, format) {
  const { attachments, files, notes, notice, settings, workspace } = context;
  const t = translator(settings?.language);
  try {
    const { targetNote } = await workspace.getContext();
    if (!targetNote) throw new Error(t('Open or right-click a Markdown note to export its bibliography.'));
    const markdown = await notes.read(targetNote);
    const references = await readLibrary(attachments, libraryPath(settings, t), t);
    const { cited, missing } = resolveCitations(markdown, references);
    if (!cited.size) {
      const keys = [...missing].slice(0, 3).join(', ').slice(0, 150);
      throw new Error(keys ? t('No matching Zotero references for {keys}.', { keys }) : t('This note has no Zotero citations to export.'));
    }

    const json = format === 'json';
    const text = json ? cslBibliography(cited) : markdownBibliography(cited, t);
    const bytes = utf8Bytes(text);
    if (bytes.length > (json ? libraryLimit : 256 * 1024)) throw new Error(t('The bibliography exceeds the export size limit.'));
    const path = await outputPath(files, targetNote, json ? '.json' : '.md', t);
    if (json) {
      await attachments.beginWrite(path);
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        await attachments.writeChunk(encodeBase64(bytes.slice(offset, offset + chunkSize)));
      }
      await attachments.finishWrite();
    } else {
      await notes.create(path, text);
    }
    const warning = missing.size === 1 ? t('1 unresolved key was skipped.')
      : missing.size ? t('{count} unresolved keys were skipped.', { count: missing.size }) : '';
    const destination = noticeText(path, 170);
    const summary = cited.size === 1 ? t('Exported 1 reference to {path}.', { path: destination })
      : t('Exported {count} references to {path}.', { count: cited.size, path: destination });
    await notice(warning ? t('{summary} {warning}', { summary, warning }) : summary);
  } catch (error) {
    await notice(noticeText(t('Zotero: {reason}', { reason: String(error?.message ?? error) })));
  }
}

export default {
  commands: {
    'export-markdown': (context) => exportBibliography(context, 'markdown'),
    'export-csl-json': (context) => exportBibliography(context, 'json'),
  },
};
