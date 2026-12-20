import init, { Model } from '@ironcalc/wasm-xlsx';
import { gunzipSync } from 'fflate';
import { openDelimited } from './delimited.ts';
import { address, openXlsx, type Cell } from './xlsx.ts';

declare const LODE_IRONCALC_WASM: string;
let engine: Promise<unknown> | undefined;

export interface Workbook {
  sheets: { name: string; index: number }[];
  value(sheet: number, cell: Cell, display?: boolean): string;
  rowWidth(sheet: number, row: number): number;
  appearance?(sheet: number, cell: Cell): { color?: string; fill?: string; bold: boolean; italic: boolean };
  editable(sheet: number, cell: Cell): boolean;
  edit(sheet: number, cell: Cell, text: string): void;
  serialize(): Uint8Array;
  accepted(bytes: Uint8Array): void;
  dispose(): void;
}

export async function openWorkbook(path: string, bytes: Uint8Array): Promise<Workbook> {
  if (!/\.xlsx$/i.test(path)) {
    const file = openDelimited(bytes, /\.tsv$/i.test(path) ? '\t' : ',');
    return {
      sheets: [{ name: 'Sheet 1', index: 0 }],
      value: (_, { row, column }) => file.get(row, column),
      rowWidth: (_, row) => file.rowWidth(row),
      editable: () => true,
      edit: (_, { row, column }, text) => file.set(row, column, text),
      serialize: file.serialize,
      accepted() {},
      dispose() {},
    };
  }

  let archive = openXlsx(bytes);
  engine ??= Promise.resolve().then(() => init({ module_or_path: gunzipSync(
    Uint8Array.from(atob(LODE_IRONCALC_WASM), (value) => value.charCodeAt(0))) }));
  await engine;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const model = Model.fromXlsx(bytes, path.split('/').at(-1)!, 'en', timezone, 'en');
  model.evaluate();
  const properties = model.getWorksheetsProperties();
  const sheets = properties.map(({ name, state }, index) => ({ name, state, index })).filter(({ state }) => state === 'visible');
  if (!sheets.length) { model.free(); throw new Error('This workbook has no visible worksheets.'); }
  const merged = new Map<number, ReturnType<Model['getMergedCells']>>();
  const edits = new Map<string, Map<string, Cell>>();
  return {
    sheets,
    value(sheet, { row, column }, display) {
      return display ? model.getFormattedCellValue(sheet, row, column) : model.getCellContent(sheet, row, column);
    },
    rowWidth(sheet, row) {
      return model.getColumnsWithData(sheet, row).reduce((last, column) => Math.max(last, column), 0);
    },
    appearance(sheet, { row, column }) {
      const { style } = model.getCellStyle(sheet, row, column);
      return { color: style.font.color == null ? undefined : model.resolveColor(style.font.color),
        fill: style.fill.color == null ? undefined : model.resolveColor(style.fill.color), bold: style.font.b, italic: style.font.i };
    },
    editable(sheet, cell) {
      const name = properties[sheet].name;
      if (!archive.canEdit(name) || !archive.canEditCell(name, cell)) return false;
      if (!merged.has(sheet)) merged.set(sheet, model.getMergedCells(sheet));
      const { row, column } = cell;
      return model.getCellArrayStructure(sheet, row, column) === 'SingleCell' && !merged.get(sheet)!.some((area) =>
        (row !== area.row || column !== area.column) && row >= area.row && row < area.row + area.height
        && column >= area.column && column < area.column + area.width);
    },
    edit(sheet, cell, text) {
      const { row, column } = cell;
      model.setUserInput(sheet, row, column, text);
      if (model.getCellArrayStructure(sheet, row, column) !== 'SingleCell') {
        model.undo();
        throw new Error('Use a formula that returns a single value in this editor.');
      }
      const name = properties[sheet].name;
      if (!edits.has(name)) edits.set(name, new Map());
      edits.get(name)!.set(address(row, column), cell);
    },
    serialize() {
      return archive.apply(model.toXlsx(), new Map([...edits].map(([name, cells]) => [name, [...cells.values()]])));
    },
    accepted(next) { archive = openXlsx(next); edits.clear(); },
    dispose() { model.free(); },
  };
}
