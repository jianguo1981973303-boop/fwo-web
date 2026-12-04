import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { processCurveConversion } from '../src/core/conversion.js';
import { readExcelFileFromBrowser, readExcelSheetsBatch } from '../src/utils/excelAdapter.js';
import { parseTextTable, hasNumericRows } from '../src/utils/fileParser.js';
import { checkFileMapping } from '../src/utils/importMapping.js';
import { analyzeTgaColumns, detectTgaColumns, isBlankCorrectedMass } from '../src/utils/tgaHeuristics.js';
import { massLabelUnits } from '../src/utils/tgaUnits.js';

function mapped(table, overrides = {}) {
  const { tempColIndex, massColIndex, mass, suggestedMassType } = analyzeTgaColumns(table);
  const mapping = {
    startRow: table.suggestedDataStartRow, tempColIndex, massColIndex,
    massUnit: suggestedMassType === 'mass_mg' ? mass.unit ?? 'mg' : '%', ...overrides
  };
  return checkFileMapping(table, mapping);
}

const fixtureRows = Array.from({ length: 8 }, (_, index) => [100 + index * 10, 10 - index / 2, 8 - index / 3]);
const stringify = rows => rows.map(row => row.join(';')).join('\n');

test('扣空白质量优先于原始质量，支持中英文标题和两种列顺序', () => {
  for (const [raw, corrected] of [
    ['原始质量(mg)', '扣空白后的质量(mg)'],
    ['未扣空白重量(mg)', '减空白重量(mg)'],
    ['原始重量(mg)', '去除空白后的质量(mg)'],
    ['Uncorrected weight (mg)', 'blank corrected weight (mg)'],
    ['Raw mass (mg)', 'corrected mass (mg)'],
    ['原始质量(mg)', '净重(mg)'],
    ['Raw weight (mg)', 'net weight (mg)']
  ]) {
    assert.equal(isBlankCorrectedMass(raw), false);
    assert.equal(isBlankCorrectedMass(corrected), true);
    for (const correctedFirst of [true, false]) {
      const headers = ['Temperature (C)', ...(correctedFirst ? [corrected, raw] : [raw, corrected])];
      const data = correctedFirst ? fixtureRows.map(([temp, r, c]) => [temp, c, r]) : fixtureRows;
      const table = parseTextTable(stringify([headers, ...data]));
      assert.equal(analyzeTgaColumns(table).massColIndex, correctedFirst ? 1 : 2);
      assert.equal(mapped(table).rawPoints[0].mass, fixtureRows[0][2]);
    }
  }
});

test('TG / TGA 识别绝对质量，DTG、DSC、DTA 和仪器干扰列保持排除', () => {
  const labels = ['DTG (mg)', 'DSC (mW)', 'DTA (mV)', 'mass derivative (mg)', '热流', '气体流速', '基线质量', '参比质量'];
  const data = fixtureRows.map(([temp, mass], i) => [temp, ...labels.map(() => i + 1), mass]);
  for (const label of ['TG (mg)', 'TGA (mg)', 'TG [g]']) {
    const columns = detectTgaColumns(['Temperature (C)', ...labels, label], data);
    assert.equal(columns.massColIndex, 1 + labels.length, label);
    assert.equal(columns.suggestedMassType, 'mass_mg');
  }
  for (const label of labels) {
    assert.equal(detectTgaColumns(['Temperature (C)', label], fixtureRows.map(row => row.slice(0, 2))).massColIndex, -1);
  }
  const dual = parseTextTable(stringify([
    ['T', 'DTG', 'TG'], ['[K]', '%/min', 'g'],
    ...fixtureRows.map(([temp, mass], i) => [temp + 273.15, i, mass / 1000])
  ]));
  assert.equal(analyzeTgaColumns(dual).massColIndex, 2);
  assert.deepEqual(mapped(dual).rawPoints[0], { temp: 373.15, mass: 10 });
});

test('超过 50 行后定位分隔符、双行表头与连续数据，保留物理行号', () => {
  for (const delimiter of [';', '\t']) {
    const prefix = [
      '仪器报告',
      '# 备注' + delimiter + '"校准人记录\r\n多行说明"',
      ...Array.from({ length: 185 }, (_, index) => '仪器说明 ' + index + ' 至 ' + (index + 1))
    ];
    const signal = [
      ['T', 'm'], ['K', 'mg'],
      ...fixtureRows.map(([temp, mass]) => [temp + 273.15, mass])
    ];
    const file = parseTextTable(prefix.join('\r\n') + '\r\n' +
      signal.map(row => row.join(delimiter)).join('\r\n'), '导出.txt');
    assert.deepEqual(file.headers, ['T [K]', 'm [mg]']);
    assert.equal(file.suggestedHeaderRow, 189);
    assert.equal(file.suggestedUnitRow, 190);
    assert.equal(file.suggestedDataStartRow, 191);
    assert.equal(file.rowNumbers.at(-1), 198);
    assert.equal(file.rows[0][0], '仪器报告');
    assert.equal(analyzeTgaColumns(file).temp.unit, 'K');
    assert.equal(mapped(file).rawPoints.length, fixtureRows.length);
    assert.ok(hasNumericRows(file.rows));
  }
});

const sandbox = { window: {} };
vm.runInNewContext(readFileSync(new URL('../public/vendor/xlsx.mini.min.js', import.meta.url), 'utf8'), sandbox);
const XLSX = sandbox.window.XLSX || sandbox.XLSX;
globalThis.XLSX = XLSX;

test('只还原 Excel 原生百分比，保留存储精度与数值段选择', async () => {
  const groups = [
    { raw: 1, format: '0%', expected: 100, native: true },
    { raw: 0.98765432109876, format: '0.0%', expected: 98.765432109876, native: true },
    { raw: 98, format: 'General', expected: 98, native: false },
    { raw: 97, format: '0.00"%"', expected: 97, native: false },
    { raw: 96, format: '0.00\\%', expected: 96, native: false },
    { raw: 0.955, format: '[Blue]0.00%', expected: 95.5, native: true },
    { raw: 0.95, format: '[>=1]0.00;[<1]0.00%', expected: 95, native: true },
    { raw: 94, format: '[>=1]0.00;[<1]0.00%', expected: 94, native: false },
    { raw: -2, format: '0.0%;0.0"%"', expected: -2, native: false },
    { raw: 0, format: '0.0%;(0.0%);"0%"', expected: 0, native: false }
  ];
  const workbook = XLSX.utils.book_new();
  const percentSheet = XLSX.utils.aoa_to_sheet([['Temp (C)', 'Mass (%)'], ...groups.map(({ raw }, i) => [70 + i, raw])]);
  groups.forEach(({ format }, i) => { percentSheet['B' + (i + 2)].z = format; });
  XLSX.utils.book_append_sheet(workbook, percentSheet, '精确百分比');

  const small = Array.from({ length: 6 }, (_, i) => [100 + i, 1 - i / 10]);
  for (const [name, hasFormat] of [['无格式wt%', false], ['百分比格式wt%', true]]) {
    const ws = XLSX.utils.aoa_to_sheet([['Temperature (C)', 'wt%'], ...small]);
    if (hasFormat) small.forEach((_, i) => { ws['B' + (i + 2)].z = '0.0%'; });
    XLSX.utils.book_append_sheet(workbook, ws, name);
  }

  const bytes = new Uint8Array(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }));
  const table = await readExcelFileFromBrowser(bytes, 'percent.xlsx', '精确百分比');
  const checked = mapped(table);
  assert.deepEqual(checked.errors, []);
  assert.equal(checked.formattedMassCount, groups.filter(group => group.native).length);
  assert.deepEqual(checked.rawPoints.map(point => point.mass), groups.map(group => group.expected));
  for (const [i, group] of groups.entries()) {
    assert.equal(table.rows[i + 1][1], String(group.raw), '原表数据保持存储值');
    assert.equal(table.excelPercentages.get(i + 1)?.get(1), group.native ? group.expected : undefined);
  }
  const [noStyle, withStyle] = await readExcelSheetsBatch(bytes, 'percent.xlsx', ['无格式wt%', '百分比格式wt%']);
  assert.equal(analyzeTgaColumns(noStyle).suggestedMassType, 'mass_mg');
  assert.equal(analyzeTgaColumns(withStyle).suggestedMassType, 'tg_percent');
  assert.deepEqual(mapped(noStyle).rawPoints.map(point => point.mass), small.map(row => row[1]));
  const converted = processCurveConversion({ tempUnit: 'C', massType: 'tg_percent', rawPoints: mapped(withStyle).rawPoints });
  assert.equal(converted.ok, true);
  assert.equal(converted.points[0].tgPercent, 100);
  assert.deepEqual(converted.points.map(point => point.tgPercent), [100, 90, 80, 70, 60, 50]);
});

test('g 支持单行与双行声明，切换单位及列映射时基于原值重算', () => {
  const grams = [0.012345, 0.011, 0.009, 0.008, 0.007, 0.006];
  const data = grams.map((mass, i) => [30 + 15 * i, mass, mass * 1000]);
  for (const heads of [
    [['Temperature (C)', 'Mass (g)', '质量(mg)']],
    [['Temperature', 'Mass', '质量'], ['℃', 'g', 'mg']]
  ]) {
    const table = parseTextTable(stringify([...heads, ...data]));
    const snapshot = JSON.stringify(table.rows);
    const value = mapped(table);
    assert.deepEqual(value.errors, []);
    assert.deepEqual(value.rawPoints.map(point => point.mass), grams.map(mass => mass * 1000));
    assert.deepEqual(value.firstMass, { row: heads.length + 1, raw: '0.012345', value: 12.345 });
    assert.deepEqual(mapped(table, { massUnit: 'mg' }).rawPoints.map(point => point.mass), grams);
    assert.deepEqual(mapped(table, { massColIndex: 2, massUnit: 'mg' }).rawPoints, value.rawPoints);
    assert.deepEqual(mapped(table, { massUnit: 'g' }).rawPoints, value.rawPoints);
    assert.equal(JSON.stringify(table.rows), snapshot);
  }
  for (const unit of ['mg', 'ug', 'μg', 'µg', 'kg', 'g/min', 'mg/g', 'g·min⁻¹']) {
    assert.notEqual(massLabelUnits('Mass (' + unit + ')').unit, 'g');
  }
});
