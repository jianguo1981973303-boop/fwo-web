import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getMockExperiment } from '../src/core/mockData.js';
import { runFwoPipeline } from '../src/core/pipeline.js';
import { parseTextTable } from '../src/utils/fileParser.js';
import { checkFileMapping, planBatchMapping } from '../src/utils/importMapping.js';
import { reviewRate } from '../src/utils/importRates.js';
import { analyzeHeatingRateFromRows, analyzeTgaColumns, resolveSheetHeatingRate } from '../src/utils/tgaHeuristics.js';

function fileMapping(table) {
  const { tempColIndex, massColIndex, mass } = analyzeTgaColumns(table);
  return {
    startRow: table.suggestedDataStartRow, tempColIndex, massColIndex, massUnit: mass.unit ?? 'mg'
  };
}

function loadRun(table, heatingRate) {
  const { temp, suggestedMassType } = analyzeTgaColumns(table);
  const check = checkFileMapping(table, fileMapping(table));
  assert.deepEqual(check.errors, []);
  return { heatingRate, tempUnit: temp.unit ?? 'C', massType: suggestedMassType, rawPoints: check.rawPoints };
}

function toKelvinFile(run) {
  return parseTextTable([
    'T;m', '[K];(mg)',
    ...run.rawPoints.map(({ temp, mass }) => `${temp + 273.15};${mass}`)
  ].join('\n'), 'kelvin.txt');
}

function compareFits(celsius, kelvin, config) {
  const fromC = runFwoPipeline(celsius, config);
  const fromK = runFwoPipeline(kelvin, config);
  assert.equal(fromC.ok, true);
  assert.equal(fromK.ok, true);
  assert.deepEqual(fromK.heatingRates, fromC.heatingRates);
  assert.equal(fromC.summary.validCount, fromC.summary.totalCount);
  assert.equal(fromK.summary.validCount, fromC.summary.validCount);
  fromK.rows.forEach((row, i) => {
    const expected = fromC.rows[i];
    assert.equal(row.alpha, expected.alpha);
    assert.ok(Math.abs(row.eaKjMol - expected.eaKjMol) < 1e-9);
    assert.ok(Math.abs(row.r2 - expected.r2) < 1e-12);
    row.temperaturesK.forEach((point, j) => {
      assert.ok(Math.abs(point.tempK - expected.temperaturesK[j].tempK) < 1e-10);
    });
  });
  return fromC.summary.meanEa;
}

test('双行简写表头跨温标复算与模拟基准一致', () => {
  const { runs, config } = getMockExperiment();
  const kelvin = runs.map(run => loadRun(toKelvinFile(run), run.heatingRate));
  assert.ok(kelvin.every(run => run.tempUnit === 'K'));
  assert.ok(Math.abs(compareFits(runs, kelvin, config) - 153.87) < 0.02);
});

const spruceRates = [5, 10, 15, 20];
const spruce = spruceRates.map(rate => new URL(
  `../真实实验数据/spruce_${String(rate).padStart(2, '0')}Kmin.csv`, import.meta.url
));
test('四炉云杉实测 ℃ 与双行 K 导入后逐点一致', {
  skip: !spruce.every(existsSync) && '当前检出未包含本地云杉实测数据'
}, () => {
  const celsius = spruce.map((file, i) => loadRun(parseTextTable(readFileSync(file, 'utf8')), spruceRates[i]));
  const kelvin = celsius.map(run => loadRun(toKelvinFile(run), run.heatingRate));
  assert.ok(celsius.every(run => run.rawPoints.length === 3706));
  const config = { alphaMin: 0.1, alphaMax: 0.8, alphaStep: 0.05 };
  const mean = compareFits(celsius, kelvin, config);
  const wrong = runFwoPipeline(kelvin.map(run => ({ ...run, tempUnit: 'C' })), config);
  assert.equal(mean.toFixed(2), '185.81');
  assert.equal(wrong.summary.meanEa.toFixed(2), '391.60');
  console.log(`云杉 ℃ 与 K 均为 ${mean.toFixed(8)} kJ/mol。温标误读对照 ${wrong.summary.meanEa.toFixed(8)} kJ/mol。`);
});

const sixRows = '300;10\n310;9\n320;8\n330;7\n340;6\n350;5';

test('保留双行原文并独立阻断温标、质量单位和百分比信号冲突', () => {
  for (const { label, units, kind, value } of [
    { label: 'Temperature (℃);Mass', units: '[K];[mg]', kind: 'temp', value: 'C' },
    { label: 'Temperature;Mass (mg)', units: '摄氏度;g', kind: 'mass', value: 'mg' },
    { label: 'Temperature;Mass (mg)', units: '℃;%', kind: 'mass', value: 'mg' },
    { label: 'Temperature;剩余质量 (%)', units: '摄氏度;失重率（%）', kind: 'mass', value: '%' }
  ]) {
    const table = parseTextTable(`${label}\n${units}\n${sixRows}`);
    assert.deepEqual(table.headerRowCells, label.split(';'));
    assert.deepEqual(table.unitRowCells, units.split(';'));
    assert.equal(table.suggestedUnitRow, 2);
    assert.equal(table.suggestedDataStartRow, 3);
    const mapping = fileMapping(table);
    const check = checkFileMapping(table, mapping);
    assert.deepEqual(check.unitConflicts.map(conflict => [conflict.kind, conflict.unit]), [[kind, value]]);
    if (kind === 'mass') assert.equal(analyzeTgaColumns(table).suggestedMassType, check.mass.massType);
    assert.ok(check.errors.length);
    const accepted = checkFileMapping(table, { ...mapping, confirmedUnits: { [kind]: true } });
    assert.deepEqual(accepted.errors, []);
    assert.equal(accepted.rawPoints.length, 6);
  }
});

test('逗号歧义按列确认，保留 Excel 风格千位线索旁的歧义和物理行号', () => {
  const table = parseTextTable(
    '# 备注;"跨行\n说明"\nTemperature (C);Mass (mg)\n1,000;3,000\n999.5;4,000\n1,000,000;2,000\n4;5\n5;4\n6;3'
  );
  const mapping = fileMapping(table);
  assert.equal(mapping.startRow, 4);
  const check = checkFileMapping(table, mapping);
  assert.deepEqual(check.rawPoints, []);
  assert.deepEqual(check.numberIssues.map(issue => issue.kind), ['temp', 'mass']);
  assert.deepEqual(check.numberIssues[0].examples, [{ row: 4, raw: '1,000', asDecimal: 1, asThousands: 1000 }]);
  const snapshot = JSON.stringify(table.rows);
  assert.equal(checkFileMapping(table, { ...mapping, numberModes: { temp: 'grouped' } }).numberIssues.length, 1);
  const confirmed = checkFileMapping(table, { ...mapping, numberModes: { temp: 'grouped', mass: 'comma' } });
  assert.deepEqual(confirmed.errors, []);
  assert.deepEqual(confirmed.rawPoints.slice(0, 3), [
    { temp: 1000, mass: 3 }, { temp: 999.5, mass: 4 }, { temp: 1000000, mass: 2 }
  ]);
  assert.equal(JSON.stringify(table.rows), snapshot);
});

test('明确逗号小数和无冲突的 DECIMAL 声明沿用，冲突时请求确认', () => {
  for (const [metadata, cells, value] of [
    ['', ['1,000', '30,5', '10,25', '0,125', '12,3456'], 1],
    ['#DECIMAL:COMMA\n', ['1,000', '10,250', '20,010', '30', '40'], 1],
    ['#DECIMAL:POINT\n', ['1,000', '1,050', '1,100.5', '1200', '1300'], 1000]
  ]) {
    const table = parseTextTable(metadata + 'T (C);Mass (mg)\n' + cells.map((cell, i) => cell + ';' + (10 - i)).join('\n'));
    const check = checkFileMapping(table, fileMapping(table));
    assert.deepEqual(check.errors, []);
    assert.equal(check.rawPoints[0].temp, value);
    if (!metadata) assert.deepEqual(check.rawPoints.map(point => point.temp), [1, 30.5, 10.25, 0.125, 12.3456]);
  }
  for (const [metadata, values] of [
    ['#DECIMAL:POINT', ['30,5', '1,000', '40', '50', '60']],
    ['#DECIMAL:COMMA', ['999.5', '1,000', '40', '50', '60']],
    ['#DECIMAL:POINT\n#DECIMAL:COMMA', ['1,000', '2,000', '40', '50', '60']]
  ]) {
    const table = parseTextTable(metadata + '\nTemperature (C);Mass (mg)\n' +
      values.map((value, i) => value + ';' + (10 - i)).join('\n'));
    assert.equal(checkFileMapping(table, fileMapping(table)).numberIssues.length, 1);
  }
});

function rampTable(temperature, unit = 'min', fileName = 'sample_10Kmin.csv') {
  const rows = Array.from({ length: 120 }, (_, i) => [i / 10, temperature(i / 10, i), 20 - i / 10]);
  const headers = [unit ? `Time (${unit})` : 'Time', 'Sample Temp (C)', 'Mass (mg)'];
  return { fileName, rows, headers };
}

test('β 保留标称与手填值，只有通过四项门槛才提供估算按钮', () => {
  const mapping = { startRow: 1, tempColIndex: 1 };
  for (const unit of ['s', 'min', 'h']) {
    const scale = { s: 60, min: 1, h: 1 / 60 }[unit];
    const table = rampTable(t => 30 + 20 * t / scale, unit);
    const review = reviewRate(table, mapping);
    assert.equal(review.rateText, '10');
    assert.match(review.rateNote, /标称 β=10.*估算 β=20/);
    assert.deepEqual(review.suggestion, { rate: 20, source: 'estimated' });
    assert.equal(reviewRate(table, mapping, null, '8.75').rateText, '8.75');
  }
  for (const rate of [10, 11]) assert.equal(reviewRate(rampTable(t => 30 + rate * t), mapping).suggestion, null);
  const absolute = rampTable(t => 30 + 11.01 * t);
  assert.equal(reviewRate(absolute, mapping).suggestion.rate, 11.01);
  const changed = rampTable(t => 30 + Math.min(t, 6) * 20 + Math.max(0, t - 6) * 27);
  assert.ok(analyzeHeatingRateFromRows(changed.rows, changed.headers).r2 >= 0.98);
  for (const bad of [
    changed,
    rampTable(t => 30 + Math.max(0, t - 1) * 20),
    rampTable(t => t < 1 ? 30 - 2 * t : 28 + 20 * (t - 1)),
    rampTable((t, i) => 50 + t * 20 + (i % 2 ? 25 : -25)),
    rampTable(t => 30 + t * 20, 'ms')
  ]) {
    const review = reviewRate(bad, mapping);
    assert.equal(review.rateText, '10');
    assert.equal(review.suggestion, null);
  }
});

test('无时间单位的曲线在导入与 Excel 预览都不会填入猜测 β', () => {
  const table = rampTable(t => 30 + 0.5 * t, '', 'sample.xlsx');
  const mapping = { startRow: 1, tempColIndex: 1 };
  const review = reviewRate(table, mapping);
  assert.equal(review.rateText, '');
  assert.equal(review.rateSource, null);
  assert.equal(review.suggestion, null);
  assert.match(review.rateNote, /时间列.*单位/);
  assert.deepEqual(resolveSheetHeatingRate(table), { rate: null, source: null });
  assert.equal(reviewRate({ ...table, fileName: 'sample_5Kmin.xlsx' }, mapping).rateText, '5');
  assert.equal(reviewRate(table, mapping, null, '7.5').rateText, '7.5');
});

test('批量列映射仅套用唯一同名列，匹配过程不更改目标数据和起始行', () => {
  function group(header, rows = sixRows, extras = {}) {
    const table = parseTextTable(header + '\n' + rows);
    return { table, mapping: fileMapping(table), input: { tempUnit: 'C', massType: 'mass_mg' }, ...extras };
  }
  const source = group('Temperature (℃);Mass (mg)');
  const reordered = group('# 说明\n# 更多\nMass [mg];Temperature (°C)', '10;300\n9;310\n8;320\n7;330\n6;340\n5;350');
  const snapshot = JSON.stringify(reordered);
  const plan = planBatchMapping(source, reordered);
  assert.equal(plan.status, 'apply');
  assert.deepEqual(plan.mapping, { tempColIndex: 1, massColIndex: 0, massUnit: 'mg' });
  assert.ok(!Object.hasOwn(plan.mapping, 'startRow'));
  assert.equal(JSON.stringify(reordered), snapshot);
  assert.equal(reordered.mapping.startRow, 4);
  assert.equal(planBatchMapping(source, group('Temperature;Mass')).status, 'pending');
  for (const [target, expected] of [
    [group('Temperature (K);Mass (mg)'), /温度单位/],
    [group('Temperature (℃);Mass (%)'), /质量单位/],
    [group('Temperature (℃);Mass (mg);Mass [mg]', sixRows.split('\n').map(row => row + ';8').join('\n')), /重名/],
    [{ ...reordered, mappingConfirmed: true }, /手动/],
    [group('Temperature (℃);Other (mg)'), /同名/],
    [group('300;11'), /真实表头/]
  ]) {
    const skipped = planBatchMapping(source, target);
    assert.equal(skipped.status, 'skip');
    assert.match(skipped.reason, expected);
  }
});
