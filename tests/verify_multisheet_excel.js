import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import {
  inspectExcelWorkbook,
  readExcelFileFromBrowser,
  readExcelSheetsBatch
} from '../src/utils/excelAdapter.js';

const xlsxSandbox = { window: {} };
const xlsxScript = new URL('../public/vendor/xlsx.mini.min.js', import.meta.url);
vm.runInNewContext(readFileSync(xlsxScript, 'utf8'), xlsxSandbox);
const XLSX = xlsxSandbox.window.XLSX || xlsxSandbox.XLSX;
globalThis.XLSX = XLSX;

async function captureReads(run) {
  const originalRead = XLSX.read;
  const reads = [];
  XLSX.read = (bytes, options) => {
    const optionsAtCall = { ...options };
    const workbook = originalRead(bytes, options);
    reads.push({ bytes, options: optionsAtCall, loadedSheetNames: Object.keys(workbook.Sheets) });
    return workbook;
  };

  try {
    return { result: await run(), reads };
  } finally {
    XLSX.read = originalRead;
  }
}

const fileName = '热重实验_20.xlsx';
const dataRates = new Map([['炉次 5 K min', 5], ['炉次_10', 10], ['炉次_15', 15], ['末炉', 20]]);
const dataSheetNames = [...dataRates.keys()];
const allSheetNames = ['说明', '空白', ...dataSheetNames];
const headers = ['温度(℃)', '质量(mg)'];
const dataRowCount = 180;
const workbook = XLSX.utils.book_new();

XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
  ['说明一', '以下是模拟热重数据'],
  ['请按炉次选择实验数据', '空白表用于核对预览']
]), '说明');
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([]), '空白');

for (const [sheetName, rate] of dataRates) {
  const points = Array.from({ length: dataRowCount }, (_, index) => [
    30 + index + rate / 10,
    100 - index / 4
  ]);
  const sheet = XLSX.utils.aoa_to_sheet([[], ['升温速率:', rate], headers, ...points]);
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
}

function writeSample() {
  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  // 复制到当前 Node.js 上下文，模拟浏览器中的 ArrayBuffer。
  return new Uint8Array(buffer).slice();
}

const bytes = writeSample();
const readOptions = { type: 'array', cellDates: true, cellText: false, cellNF: true, nodim: true };
const resolvedSheets = [];
const { result: inspected, reads: previewReads } = await captureReads(() => inspectExcelWorkbook(bytes, fileName, {
  rateResolver(context) {
    const { sheetName, fileName: resolverFileName, rows, headers: resolverHeaders, startRow } = context;
    assert.equal(resolverFileName, fileName);
    assert.equal(rows.length, 120);
    assert.deepEqual(resolverHeaders, headers);
    assert.equal(startRow, 4);
    resolvedSheets.push(sheetName);
    return { rate: dataRates.get(sheetName), source: 'custom' };
  }
}));

assert.equal(previewReads.length, 1);
assert.equal(previewReads[0].bytes, bytes);
assert.deepEqual(previewReads[0].options, { ...readOptions, sheetRows: 120 });
assert.deepEqual(previewReads[0].loadedSheetNames, allSheetNames);
assert.equal(inspected.fileName, fileName);
assert.equal(inspected.rawBytes, bytes);
assert.deepEqual(inspected.sheets.map(sheet => sheet.sheetName), allSheetNames);
assert.deepEqual(resolvedSheets, dataSheetNames);

for (const sheet of inspected.sheets) {
  const expectedRate = dataRates.get(sheet.sheetName) ?? null;
  assert.ok(sheet.previewRowCount <= 120);
  assert.equal(sheet.hasNumericData, expectedRate !== null);
  assert.equal(sheet.suggestedRate, expectedRate);
  assert.equal(sheet.rateSource, expectedRate === null ? null : 'custom');
}
assert.equal(inspected.sheets[1].previewRowCount, 0);
console.log('PASS  单次扫描全部工作表，截断预览并透传速率解析结果');

const defaults = await inspectExcelWorkbook(bytes.slice(), fileName);
assert.equal(defaults.workbookId, inspected.workbookId);
for (const sheet of defaults.sheets) {
  const expectedRate = dataRates.get(sheet.sheetName) ?? null;
  assert.equal(sheet.suggestedRate, expectedRate);
  const source = sheet.sheetName === '末炉' ? 'file' : 'sheet';
  assert.equal(sheet.rateSource, expectedRate === null ? null : source);
}

const noRate = await inspectExcelWorkbook(bytes, '热重实验.xlsx', { previewRows: 8 });
const unnamedSheet = noRate.sheets.find(sheet => sheet.sheetName === '末炉');
assert.equal(unnamedSheet.previewRowCount, 8);
assert.equal(unnamedSheet.hasNumericData, true);
assert.equal(unnamedSheet.suggestedRate, null);
assert.equal(unnamedSheet.rateSource, null);

const fourRows = await inspectExcelWorkbook(bytes, fileName, { previewRows: 7 });
assert.ok(fourRows.sheets.every(sheet => !sheet.hasNumericData));

workbook.Sheets['说明'].A1.v = '说明二';
const changedBytes = writeSample();
assert.equal(changedBytes.byteLength, bytes.byteLength);
const changed = await inspectExcelWorkbook(changedBytes, fileName);
assert.notEqual(changed.workbookId, inspected.workbookId);
console.log('PASS  工作表名和文件名回退、五行阈值及工作簿指纹');

const selectedNames = [dataSheetNames[3], dataSheetNames[0], dataSheetNames[2]];
const { result: tables, reads: batchReads } = await captureReads(
  () => readExcelSheetsBatch(bytes, fileName, selectedNames)
);
assert.equal(batchReads.length, 1);
assert.equal(batchReads[0].bytes, bytes);
assert.deepEqual(batchReads[0].options, { ...readOptions, sheets: selectedNames });
assert.deepEqual(new Set(batchReads[0].loadedSheetNames), new Set(selectedNames));
assert.equal(tables.length, 3);
assert.deepEqual(tables.map(table => table.activeSheetName), selectedNames);

for (const [index, table] of tables.entries()) {
  assert.equal(table.totalRows, dataRowCount + 3);
  assert.deepEqual([...table.sheetNames], allSheetNames);
  assert.equal(table.rawBytes, bytes);
  const single = await readExcelFileFromBrowser(bytes, fileName, selectedNames[index]);
  assert.deepEqual(table, single);
}

const repeatedNames = [...selectedNames, selectedNames[0]];
const { result: repeatedTables, reads: repeatedReads } = await captureReads(
  () => readExcelSheetsBatch(bytes.buffer, fileName, repeatedNames)
);
assert.equal(repeatedReads.length, 1);
assert.deepEqual(repeatedReads[0].options.sheets, selectedNames);
assert.deepEqual(repeatedTables.map(table => table.activeSheetName), repeatedNames);
for (const table of repeatedTables) assert.equal(table.rawBytes, repeatedTables[0].rawBytes);

const file = new File([bytes], fileName);
const [blankTable] = await readExcelSheetsBatch(file, undefined, ['空白']);
assert.equal(blankTable.fileName, fileName);
assert.equal(blankTable.totalRows, 0);
console.log('PASS  单次完整解析所选表，保持请求顺序和单表读取兼容性');

const invalidBytes = Uint8Array.of(1, 2, 3, 4);
await assert.rejects(inspectExcelWorkbook(invalidBytes, fileName), /另存为 \.xlsx 工作簿/);
await assert.rejects(inspectExcelWorkbook(bytes, fileName, { previewRows: 0 }), /预览行数必须是正整数/);
await assert.rejects(readExcelSheetsBatch(invalidBytes, fileName, selectedNames), /另存为 \.xlsx 工作簿/);
await assert.rejects(readExcelSheetsBatch(bytes, fileName, []), /至少选择一个工作表/);
await assert.rejects(readExcelSheetsBatch(bytes, fileName, ['不存在']), /找不到工作表「不存在」/);
console.log('PASS  无效 XLSX、预览行数及工作表选择的中文错误');

const longBook = XLSX.utils.book_new();
for (const [name, length, filler] of [['说明前缀', 245, ['仪器说明']], ['空白前缀', 240, []], ['超长稀疏', 710, []]]) {
  const prefix = Array.from({ length }, (_, i) => i % 100 === 80 && name === '超长稀疏' ? ['备注'] : filler);
  const data = Array.from({ length: 12 }, (_, i) => [200 + i, 90 - i]);
  XLSX.utils.book_append_sheet(longBook, XLSX.utils.aoa_to_sheet([...prefix, headers, ...data]), name);
}
const longBytes = new Uint8Array(XLSX.write(longBook, {type:'array', bookType:'xlsx'}));
const quick = await inspectExcelWorkbook(longBytes, 'long.xlsx');
assert.ok(quick.sheets.every(s => !s.hasNumericData));
const named = ['空白前缀', '说明前缀'];
const deep = await captureReads(() => inspectExcelWorkbook(longBytes, 'long.xlsx', { previewRows: 600, sheetNames: named, workbookId: quick.workbookId }));
assert.equal(deep.reads.length, 1);
assert.deepEqual(new Set(deep.reads[0].loadedSheetNames), new Set(named));
assert.ok(deep.result.sheets.every(s => s.hasNumericData));
for (const table of await readExcelSheetsBatch(longBytes, 'long.xlsx', longBook.SheetNames)) {
  assert.deepEqual(Array.from(table.rows.slice(table.suggestedDataStartRow - 1), r => Array.from(r, Number)),
    Array.from({ length: 12 }, (_, i) => [200 + i, 90 - i]));
}
console.log('PASS  空白、连续说明与稀疏说明前缀支持指定表深探和超长表完整读取');
