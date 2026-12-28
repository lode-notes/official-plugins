import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { initSync, Model } from '@ironcalc/wasm-xlsx';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { JSDOM } from 'jsdom';
import { openDelimited } from './src/delimited.ts';
import { activate } from './src/plugin.ts';
import { address, openXlsx, parseAddress } from './src/xlsx.ts';

const { window } = new JSDOM();
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;
const wasm = readFileSync(new URL('./node_modules/@ironcalc/wasm-xlsx/wasm_bg.wasm', import.meta.url));
initSync({ module: wasm });
globalThis.LODE_SPREADSHEET_CSS = '';
globalThis.LODE_IRONCALC_WASM = gzipSync(wasm).toString('base64');

test('CSV retains literal values, BOM, quoted newlines and line endings', () => {
  const file = openDelimited(strToU8('\ufeffid,description\r\n0001,"a ""quote""\nand a comma, here"\r\n'), ',');
  assert.equal(file.get(2, 1), '0001');
  assert.equal(file.get(2, 2), 'a "quote"\nand a comma, here');
  file.set(3, 2, '=1+1');
  assert.equal(new TextDecoder('utf-8', { ignoreBOM: true }).decode(file.serialize()),
    '\ufeffid,description\r\n0001,"a ""quote""\nand a comma, here"\r\n,=1+1\r\n');
  assert.throws(() => openDelimited(strToU8('id,"unterminated'), ','), /unclosed/);
});

test('TSV accepts quoted tabs and writes edited fields in the correct column', () => {
  const file = openDelimited(strToU8('id\tvalue\n1\t"with\ta tab"'), '\t');
  assert.equal(file.get(2, 2), 'with\ta tab');
  file.set(2, 3, 'x');
  assert.equal(strFromU8(file.serialize()), 'id\tvalue\n1\t"with\ta tab"\tx');
});

test('cell navigation covers the Excel address range', () => {
  assert.deepEqual(parseAddress(' xfd1048576 '), { row: 1_048_576, column: 16_384 });
  assert.equal(address(1048576, 16384), 'XFD1048576');
  for (const value of ['A0', 'A1048577', 'XFE1', '../A1']) assert.equal(parseAddress(value), undefined);
});

function withModel(run) {
  const model = new Model('Fixture', 'en', 'UTC', 'en');
  try { return run(model); } finally { model.free(); }
}

test('XLSX saves edited cells and keeps original styles, untouched sheets, and drawing parts', () => withModel((model) => {
  model.newSheet();
  model.setUserInput(0, 1, 1, '10');
  model.setUserInput(0, 1, 2, '=A1*2');
  model.setUserInput(0, 1, 3, '20%');
  model.setUserInput(1, 1, 1, 'Second sheet');
  const source = unzipSync(model.toXlsx());
  source['xl/charts/chart1.xml'] = strToU8('<chart fixture="preserve"/>');
  const sheet = 'xl/worksheets/sheet1.xml';
  const firstSheet = strFromU8(source[sheet]);
  const archive = openXlsx(zipSync(source));
  model.setUserInput(0, 1, 1, '30');
  model.setUserInput(0, 1, 3, '25%');
  model.setUserInput(0, 1, 4, "'0010");
  model.setUserInput(0, 2, 1, '=B1+5');
  model.setUserInput(0, 4, 1, 'New row');
  const cells = ['A1', 'C1', 'D1', 'A2', 'A4'].map(parseAddress);
  const output = archive.apply(model.toXlsx(), new Map([['Sheet1', cells]]));
  const saved = unzipSync(output);
  for (const path of ['xl/styles.xml', 'xl/charts/chart1.xml', 'xl/worksheets/sheet2.xml', 'xl/sharedStrings.xml']) {
    assert.deepEqual(saved[path], source[path]);
  }
  assert.match(strFromU8(saved['xl/workbook.xml']), /fullCalcOnLoad="1"/);
  assert.equal(strFromU8(saved[sheet]).match(/r="C1" s="(\d+)"/)[1], firstSheet.match(/r="C1" s="(\d+)"/)[1]);
  assert.deepEqual([...strFromU8(saved[sheet]).matchAll(/<row r="(\d+)"/g)].map((part) => part[1]), ['1', '2', '4']);
  const reopened = Model.fromXlsx(output, 'Fixture', 'en', 'UTC', 'en');
  try {
    reopened.evaluate();
    assert.equal(reopened.getFormattedCellValue(0, 1, 2), '60');
    assert.equal(reopened.getFormattedCellValue(0, 1, 3), '25%');
    assert.equal(reopened.getFormattedCellValue(0, 1, 4), '0010');
    assert.equal(reopened.getFormattedCellValue(0, 2, 1), '65');
    assert.equal(reopened.getFormattedCellValue(0, 4, 1), 'New row');
    assert.equal(reopened.getFormattedCellValue(1, 1, 1), 'Second sheet');
  } finally { reopened.free(); }
}));

test('shared formula ranges and protected worksheets are read-only', () => withModel((model) => {
  model.setUserInput(0, 1, 1, '=10');
  const files = unzipSync(model.toXlsx());
  const path = 'xl/worksheets/sheet1.xml';
  const sheet = strFromU8(files[path]);
  files[path] = strToU8(sheet.replace('<f>10</f>', '<f t="shared" si="0" ref="A1:A3">10</f>'));
  const archive = openXlsx(zipSync(files));
  assert.equal(archive.canEditCell('Sheet1', parseAddress('A2')), false);
  assert.equal(archive.canEditCell('Sheet1', parseAddress('B2')), true);
  files[path] = strToU8(sheet.replace('</sheetData>', '</sheetData><sheetProtection sheet="1"/>'));
  assert.equal(openXlsx(zipSync(files)).canEdit('Sheet1'), false);
}));

test('copy row uses formatted values from the selected worksheet, including off-page cells', async (t) => {
  const bytes = withModel((model) => {
    model.newSheet();
    model.setUserInput(0, 2, 1, 'Wrong sheet');
    model.setUserInput(1, 2, 1, '20%');
    model.setUserInput(1, 2, 3, '=A2*100');
    model.setUserInput(1, 2, 13, 'North | South\nTotal');
    return model.toXlsx();
  });
  const { window } = new JSDOM('<main></main>');
  const path = 'test.xlsx';
  const copied = [];
  let denyClipboard = false;
  Object.defineProperty(window.navigator, 'clipboard', { value: {
    async writeText(text) {
      if (denyClipboard) throw new Error('Permission denied.');
      copied.push(text);
    },
  } });
  let mount;
  const signal = new AbortController().signal;
  const stop = activate({
    platform: 'desktop', signal, addStyle: () => () => {},
    settings: { 'grid-page-size': '14 rows × 6 columns', 'enter-movement': 'Move right' },
    projectFiles: { stat: async () => ({ path, size: bytes.length, stamp: '1' }), read: async () => bytes },
    workspace: { registerFileViewer(extension, viewer) {
      if (extension === 'xlsx') mount = viewer;
      return () => {};
    } },
  });
  const root = window.document.querySelector('main');
  const close = mount(root, { path, signal });
  t.after(() => { close(); stop(); window.close(); });
  const copy = [...root.querySelectorAll('button')].find((button) => button.textContent === 'Copy row as Markdown');
  assert.equal(copy.disabled, true);
  await new Promise(setImmediate);
  assert.equal(copy.disabled, false);
  const sheets = root.querySelector('select');
  sheets.value = '1';
  sheets.dispatchEvent(new window.Event('change'));
  root.querySelector('[data-cell="A2"]').click();
  assert.equal(root.querySelector('tbody').rows.length, 14);
  assert.equal(root.querySelector('tbody tr').querySelectorAll('td').length, 6);
  assert.equal(root.querySelector('[data-cell="A2"]').textContent, '20%');
  assert.equal(root.querySelector('[data-cell="C2"]').textContent, '20');
  assert.equal(root.querySelector('[data-cell="M2"]'), null);
  copy.click();
  await new Promise(setImmediate);
  const values = ['20%', '', '20', ...Array(9).fill(''), 'North \\| South<br>Total'];
  assert.deepEqual(copied, [`| ${values.join(' | ')} |`]);
  assert.equal(root.querySelector('[role="status"]').textContent, 'Copied row 2 as Markdown.');
  denyClipboard = true;
  copy.click();
  await new Promise(setImmediate);
  assert.match(root.querySelector('[role="alert"]').textContent, /Could not copy row 2.*Permission denied/);
  const cellEditor = root.querySelector('textarea');
  cellEditor.value = '25%';
  cellEditor.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
  assert.equal(root.querySelector('[data-cell="A2"]').textContent, '25%');
  assert.equal(root.querySelector('[data-cell="C2"]').textContent, '25');
  assert.equal(root.querySelector('[data-cell="B2"]'), window.document.activeElement);
});
