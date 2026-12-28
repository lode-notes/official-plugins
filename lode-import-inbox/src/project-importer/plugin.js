import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { strToU8 } from 'fflate';
import { byteSize, decodeBase64, encodeBase64, equalBytes } from './encoding.js';
import { folderExport, parseExport, sourceLimit } from './formats.js';
import { parentOf, projectPath } from './paths.js';

const chunkSize = 256 * 1024;
const noteLimit = 240 * 1024;
const pageSize = 100;
const batchSize = 4;

const text = (value) => ({ type: 'text', text: value });
const input = (id, label, value) => ({ type: 'input', id, label, value });
const button = (action, label) => ({ type: 'button', action, label });

async function readAttachment(context, path) {
  let part = await context.attachments.readChunk(path, 0, chunkSize);
  if (part.size > sourceLimit) throw new Error('Choose a file of 2 MiB or less: ' + path);
  const bytes = new Uint8Array(part.size);
  let offset = 0;
  while (true) {
    const decoded = decodeBase64(part.data);
    bytes.set(decoded, offset);
    offset += decoded.length;
    if (part.nextOffset === null) {
      if (offset !== bytes.length) throw new Error('The file changed while it was being read: ' + path);
      return { bytes, version: part.version };
    }
    if (part.nextOffset !== offset || !decoded.length) throw new Error('Invalid attachment read offset.');
    part = await context.attachments.readChunk(path, offset, chunkSize, part.version);
  }
}

async function getPlan(context, source, destination) {
  if (source === destination || destination.toLowerCase().startsWith(source.toLowerCase() + '/')) {
    throw new Error('Choose a destination outside the export source.');
  }
  const entry = await context.files.stat(source);
  if (!entry) throw new Error('The source is missing. Copy it into the project and refresh the file explorer.');
  if (entry.kind === 'folder') {
    const entries = [];
    for (let offset = 0; offset <= 1000; offset += pageSize) {
      const page = await context.files.list(source, offset, pageSize);
      entries.push(...page);
      if (entries.length > 1000) throw new Error('Use a source folder with at most 1,000 direct entries.');
      if (page.length < pageSize) break;
    }
    const items = folderExport(entries);
    if (!items.length) throw new Error('The folder has no supported direct files. Select a folder containing notes or choose an export archive.');
    const fingerprint = bytesToHex(sha256(strToU8(JSON.stringify(items.map(({ source: path, modifiedAt }) => [path, modifiedAt])))));
    return { fingerprint, items };
  }
  if (entry.kind !== 'attachment') throw new Error('Use Import Inbox for a single Markdown note or choose a folder.');
  const { bytes, version } = await readAttachment(context, source);
  const items = parseExport(source, bytes);
  if (!items.length || items.length > 1000) throw new Error('Choose an export containing between 1 and 1,000 items.');
  return { fingerprint: version, items };
}

async function convertedItem(context, item) {
  if (!item.convert) return item;
  if (item.sourceKind === 'note') {
    const markdown = await context.notes.read(item.source);
    if (byteSize(markdown) > noteLimit) throw new Error('Markdown exceeds 240 KiB: ' + item.source);
    return item.convert(strToU8(markdown));
  }
  return item.convert((await readAttachment(context, item.source)).bytes);
}

async function ensureFolder(context, folder) {
  const parts = folder.split('/');
  if (parts.length > 16) throw new Error('Choose a shallower destination folder.');
  let path = '';
  for (const part of parts) {
    path = path ? path + '/' + part : part;
    const existing = await context.files.stat(path);
    if (existing?.kind === 'folder') continue;
    if (existing) throw new Error('A file is using the destination folder name: ' + path);
    await context.folders.create(path);
  }
}

async function saveItem(context, destination, item) {
  const path = projectPath(destination + '/' + item.path);
  if (item.kind === 'note' && byteSize(item.markdown) > noteLimit) {
    throw new Error('Markdown exceeds 240 KiB: ' + item.path);
  }
  const existing = await context.files.stat(path);
  if (existing) {
    if (existing.kind === 'note' && item.kind === 'note' && await context.notes.read(path) === item.markdown) return false;
    if (existing.kind === 'attachment' && item.kind === 'attachment'
      && equalBytes((await readAttachment(context, path)).bytes, item.bytes)) return false;
    throw new Error('A different item already uses ' + path + '. Move it or preview a new destination.');
  }
  await ensureFolder(context, parentOf(path));
  if (item.kind === 'note') await context.notes.create(path, item.markdown);
  else {
    const id = await context.transfers.begin(path);
    try {
      for (let offset = 0; offset < item.bytes.length;) {
        const part = item.bytes.subarray(offset, offset + chunkSize);
        const next = await context.transfers.write(id, offset, encodeBase64(part));
        if (next !== offset + part.length) throw new Error('The attachment write ended early: ' + path);
        offset = next;
      }
      await context.transfers.finish(id);
    } catch (error) {
      await context.transfers.cancel(id).catch(() => {});
      throw error;
    }
  }
  return true;
}

function statusView(state, status, actions, extra = []) {
  return {
    state: JSON.stringify(state),
    blocks: [
      input('source', 'Export file or folder path', state.source ?? ''),
      input('destination', 'Destination folder', state.destination ?? 'Imported'),
      text(status), ...extra, ...actions,
    ],
  };
}

function bounded(value) {
  let result = '';
  for (const character of String(value).toWellFormed()) {
    if (byteSize(result + character) > 450) return result + '…';
    result += character;
  }
  return result;
}

function fieldValue(value) {
  let result = '';
  for (const character of value.toWellFormed().replace(/\p{Cc}/gu, '')) {
    if (byteSize(result + character) > 1024) break;
    result += character;
  }
  return result;
}

export async function importPanel(context) {
  const previous = context.state ? JSON.parse(context.state) : {};
  const { action, values } = context;
  const sourceInput = String(values.source ?? previous.source ?? '');
  const destinationInput = String(values.destination ?? previous.destination ?? 'Imported');
  let state = { source: fieldValue(sourceInput), destination: fieldValue(destinationInput) };
  const preview = button('preview', 'Preview import');
  if (!action) {
    return statusView(state, 'Copy an export file or folder into the project, then enter its path.', [preview]);
  }
  try {
    const source = projectPath(sourceInput), destination = projectPath(destinationInput);
    state = { source, destination };
    const { items, fingerprint } = await getPlan(context, source, destination);
    if (action === 'preview') {
      const sample = items.slice(0, 8).map(({ path }) => bounded(path));
      const firstNote = items.find((item) => item.kind === 'note' || item.path.endsWith('.md'));
      const sampleNote = firstNote ? await convertedItem(context, firstNote) : undefined;
      state = { ...state, fingerprint, position: 0, total: items.length, created: 0, skipped: 0 };
      return statusView(state, String(items.length) + ' items will be checked. Existing files are protected.',
        [preview, button('import', 'Import first batch')],
        [{ type: 'list', items: sample }, ...(sampleNote?.markdown ? [text(bounded(sampleNote.markdown))] : [])]);
    }
    if (source !== previous.source || destination !== previous.destination || fingerprint !== previous.fingerprint || items.length !== previous.total) {
      throw new Error('The import source or destination changed. Preview again before importing.');
    }
    state = { ...previous };
    const startTime = Date.now();
    while (state.position < items.length) {
      const item = await convertedItem(context, items[state.position]);
      if (item && await saveItem(context, destination, item)) state.created++;
      else state.skipped++;
      state.position++;
      if (state.position - previous.position >= batchSize || item?.kind === 'attachment' || Date.now() - startTime >= 1500) break;
    }
    const done = state.position === items.length;
    const count = 'Created ' + state.created + ', skipped ' + state.skipped + ', checked ' + state.position + ' of ' + state.total + '.';
    return statusView(state, (done ? 'Import complete. ' : '') + count, done ? [preview] : [button('import', 'Import next batch'), preview]);
  } catch (error) {
    const actions = state.fingerprint ? [button('import', 'Retry batch'), preview] : [preview];
    return statusView(state, bounded(error?.message ?? error), actions);
  }
}

export default {
  commands: {
    async import(context) {
      const workspace = await context.workspace.getContext();
      const source = ['attachment', 'folder'].includes(workspace.menu) ? workspace.targetPath : '';
      await context.workspace.openModal('import', JSON.stringify({ source }));
    },
  },
  panels: { import: importPanel },
};
