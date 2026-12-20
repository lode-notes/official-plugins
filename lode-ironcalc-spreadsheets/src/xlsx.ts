import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const contentTypes = 'http://schemas.openxmlformats.org/package/2006/content-types';
const workbookPart = 'xl/workbook.xml';
const workbookRels = 'xl/_rels/workbook.xml.rels';
export const excelRows = 1_048_576;
export const excelColumns = 16_384;
export type Cell = { row: number; column: number };

export function address(row: number, column: number) {
  let letters = '';
  while (column > 0) {
    const digit = (column - 1) % 26;
    letters = String.fromCharCode(65 + digit) + letters;
    column = Math.floor((column - 1) / 26);
  }
  return letters + (row || '');
}

export function parseAddress(value: string): Cell | undefined {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/i.exec(value.trim());
  if (!match) return;
  const row = Number(match[2]);
  let column = 0;
  for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
  if (row <= excelRows && column <= excelColumns) return { row, column };
}

const named = (element: Element, name: string) => [...element.children].filter((child) =>
  child.namespaceURI === element.namespaceURI && child.localName === name);
const one = (element: Element, name: string) => named(element, name)[0];

function archivePath(target: string) {
  if (!target || /[\\?#:%]/.test(target) || target.startsWith('//')) throw new Error('Unsupported workbook part path.');
  const parts = target.startsWith('/') ? [] : ['xl'];
  for (const part of target.replace(/^\//, '').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) throw new Error('Invalid workbook part path.');
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}

function xml(parts: Record<string, Uint8Array>, path: string, namespace: string, root: string) {
  if (!Object.hasOwn(parts, path)) throw new Error(`Missing workbook part ${path}.`);
  const bytes = parts[path];
  const source = bytes[0] === 0xff && bytes[1] === 0xfe ? new TextDecoder('utf-16le').decode(bytes)
    : bytes[0] === 0xfe && bytes[1] === 0xff ? new TextDecoder('utf-16be').decode(bytes) : strFromU8(bytes);
  if (/<!DOCTYPE/i.test(source)) throw new Error('Unsupported declaration in workbook XML.');
  const document = new DOMParser().parseFromString(source, 'application/xml');
  const element = document.documentElement;
  if (element?.namespaceURI !== namespace || element.localName !== root || document.querySelector('parsererror')) {
    throw new Error(`Unsupported or invalid workbook part ${path}.`);
  }
  return element;
}

function unpack(bytes: Uint8Array) {
  let total = 0;
  return unzipSync(bytes, { filter({ name, originalSize }) {
    if (name === '__proto__' || /^_xmlsignatures\//i.test(name)) throw new Error('Signed or unsupported workbook package.');
    total += originalSize;
    if (total > 128 * 1024 * 1024) throw new Error('The workbook contains more than 128 MiB of expanded data.');
    return true;
  } });
}

function openParts(bytes: Uint8Array) {
  const parts = unpack(bytes);
  const workbook = xml(parts, workbookPart, spreadsheet, 'workbook');
  const relations = xml(parts, workbookRels, packageRelationships, 'Relationships');
  const sheets = one(workbook, 'sheets');
  if (!sheets) throw new Error('The workbook has no sheets.');
  const relationships = new Map(named(relations, 'Relationship').map((relation) => [relation.getAttribute('Id'), relation]));
  const sheetPaths = new Map<string, string>();
  for (const sheet of named(sheets, 'sheet')) {
    const relation = relationships.get(sheet.getAttributeNS(officeRelationships, 'id'));
    const name = sheet.getAttribute('name');
    if (name && relation?.getAttribute('Type') === `${officeRelationships}/worksheet` && relation.getAttribute('TargetMode') !== 'External') {
      sheetPaths.set(name, archivePath(relation.getAttribute('Target') ?? ''));
    }
  }
  return { parts, workbook, relations, sheetPaths };
}

function orderedElements(parent: Element, tag: string, items: { key: number; value: string }[], key: (element: Element) => number) {
  // Insert before the next existing row or cell, preserving extension nodes at the end.
  const elements = named(parent, tag);
  const trailing = elements.length ? elements.at(-1)!.nextElementSibling : parent.firstElementChild;
  const ordered = items.sort((a, b) => a.key - b.key);
  let index = 0;
  return ordered.map((item) => {
    while (index < elements.length && key(elements[index]) < item.key) index++;
    const next = elements[index];
    if (next && key(next) === item.key) return next;
    const element = parent.ownerDocument.createElementNS(spreadsheet, tag);
    element.setAttribute('r', item.value);
    parent.insertBefore(element, next ?? trailing);
    return element;
  });
}

export function openXlsx(bytes: Uint8Array) {
  const original = openParts(bytes);
  const { parts, workbook, relations, sheetPaths } = original;
  const docs = new Map<string, Element>();
  const protectedRanges = new Map<string, readonly [Cell, Cell][]>();
  const sheet = (name: string) => {
    const path = sheetPaths.get(name);
    if (!path) throw new Error(`The sheet ${name} cannot be edited.`);
    if (!docs.has(name)) docs.set(name, xml(parts, path, spreadsheet, 'worksheet'));
    return docs.get(name)!;
  };
  const ranges = (name: string) => {
    if (protectedRanges.has(name)) return protectedRanges.get(name)!;
    const data = one(sheet(name), 'sheetData');
    const found: [Cell, Cell][] = [];
    for (const row of data ? named(data, 'row') : []) {
      for (const cell of named(row, 'c')) {
        const formula = one(cell, 'f');
        const ref = cell.hasAttribute('cm') || cell.hasAttribute('vm') ? cell.getAttribute('r')
          : formula?.getAttribute('ref') ?? (formula?.getAttribute('t') === 'shared' ? cell.getAttribute('r') : null);
        if (!ref) continue;
        const [start, end = start] = ref.split(':');
        const first = parseAddress(start);
        const last = parseAddress(end);
        if (first && last) found.push([first, last]);
      }
    }
    protectedRanges.set(name, found);
    return found;
  };

  return {
    canEdit(name: string) { return sheetPaths.has(name) && !one(sheet(name), 'sheetProtection'); },
    canEditCell(name: string, { row, column }: Cell) {
      return !ranges(name).some(([first, last]) => row >= first.row && row <= last.row && column >= first.column && column <= last.column);
    },
    apply(generatedBytes: Uint8Array, edits: ReadonlyMap<string, readonly Cell[]>) {
      // Use the engine's cell values and formula serialization while retaining the original package.
      const generated = openParts(generatedBytes);
      const shared = generated.parts['xl/sharedStrings.xml']
        ? named(xml(generated.parts, 'xl/sharedStrings.xml', spreadsheet, 'sst'), 'si') : [];
      const output = { ...parts };
      const serializer = new XMLSerializer();
      const save = (path: string, root: Element) => { output[path] = strToU8(serializer.serializeToString(root)); };
      for (const [name, cells] of edits) {
        const path = sheetPaths.get(name)!;
        const destination = sheet(name).cloneNode(true) as Element;
        const source = xml(generated.parts, generated.sheetPaths.get(name) ?? '', spreadsheet, 'worksheet');
        const sourceRows = new Map(named(one(source, 'sheetData')!, 'row').map((row) => [Number(row.getAttribute('r')), row]));
        const data = one(destination, 'sheetData')!;
        const rowsToWrite = new Map<number, Cell[]>();
        for (const cell of cells) {
          if (!rowsToWrite.has(cell.row)) rowsToWrite.set(cell.row, []);
          rowsToWrite.get(cell.row)!.push(cell);
        }
        const rows = orderedElements(data, 'row', [...rowsToWrite.keys()].map((row) => ({ key: row, value: String(row) })),
          (element) => Number(element.getAttribute('r')));
        for (const row of rows) {
          const rowNumber = Number(row.getAttribute('r'));
          const sourceRow = sourceRows.get(rowNumber);
          const sourceCells = new Map((sourceRow ? named(sourceRow, 'c') : []).map((cell) => [cell.getAttribute('r'), cell]));
          const targets = orderedElements(row, 'c', rowsToWrite.get(rowNumber)!.map(({ column }) =>
            ({ key: column, value: address(rowNumber, column) })), (element) => parseAddress(element.getAttribute('r') ?? '')?.column ?? 0);
          for (const target of targets) {
            const cell = sourceCells.get(target.getAttribute('r'));
            const formula = cell && one(cell, 'f');
            if (formula?.hasAttribute('ref') || (formula?.hasAttribute('t') && formula.getAttribute('t') !== 'normal')) {
              throw new Error('Array and spill formulas cannot be written into this workbook.');
            }
            for (const child of [...target.children]) if (['f', 'v', 'is'].includes(child.localName)) child.remove();
            const type = cell?.getAttribute('t');
            target.removeAttribute('t');
            if (type === 's') {
              const value = shared[Number(one(cell!, 'v')?.textContent)];
              if (!value) throw new Error('The spreadsheet engine returned an invalid string.');
              const inline = target.ownerDocument.createElementNS(spreadsheet, 'is');
              for (const child of [...value.children]) inline.append(target.ownerDocument.importNode(child, true));
              target.setAttribute('t', 'inlineStr');
              target.insertBefore(inline, target.firstElementChild);
            } else if (cell) {
              if (type) target.setAttribute('t', type);
              for (const child of [...cell.children].filter(({ localName }) => ['f', 'v', 'is'].includes(localName))) {
                target.insertBefore(target.ownerDocument.importNode(child, true), one(target, 'extLst') ?? null);
              }
            }
          }
        }
        // The optional range may no longer include newly written cells.
        one(destination, 'dimension')?.remove();
        save(path, destination);
      }
      const nextWorkbook = workbook.cloneNode(true) as Element;
      const calculation = one(nextWorkbook, 'calcPr') ?? nextWorkbook.ownerDocument.createElementNS(spreadsheet, 'calcPr');
      if (!calculation.parentNode) {
        const following = ['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes', 'webPublishing',
          'fileRecoveryPr', 'webPublishObjects', 'extLst'];
        nextWorkbook.insertBefore(calculation, [...nextWorkbook.children].find(({ localName }) => following.includes(localName)) ?? null);
      }
      calculation.setAttribute('fullCalcOnLoad', '1');
      save(workbookPart, nextWorkbook);

      const nextRelations = relations.cloneNode(true) as Element;
      const chain = named(nextRelations, 'Relationship').find((entry) => entry.getAttribute('Type') === `${officeRelationships}/calcChain`);
      if (chain) {
        const path = archivePath(chain.getAttribute('Target') ?? '');
        delete output[path];
        chain.remove();
        save(workbookRels, nextRelations);
        const types = xml(parts, '[Content_Types].xml', contentTypes, 'Types');
        named(types, 'Override').find((entry) => entry.getAttribute('PartName') === `/${path}`)?.remove();
        save('[Content_Types].xml', types);
      }
      return zipSync(output);
    },
  };
}
