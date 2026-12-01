import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const xlsxSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.resolve('public/vendor/xlsx.mini.min.js'), 'utf8'), xlsxSandbox);
const XLSX = xlsxSandbox.window.XLSX || xlsxSandbox.XLSX;
globalThis.XLSX = XLSX;

import {
  decodeTextBytes,
  extractPointsFromTable,
  guessHeatingRateFromFileName,
  readTextFileFromBrowser
} from '../src/utils/fileParser.js';
import {
  buildExcelBytes,
  inspectExcelWorkbook,
  readExcelFileFromBrowser,
  readExcelSheetsBatch
} from '../src/utils/excelAdapter.js';
import { detectTgaColumns, resolveSheetHeatingRate } from '../src/utils/tgaHeuristics.js';
import {
  buildCurveRows,
  buildFitRows,
  buildSummaryRows,
  buildTemperatureRows,
  experimentHeading,
  getExportData,
  toCsv
} from '../src/utils/exporter.js';
import { runFwoPipeline } from '../src/core/pipeline.js';
import { summarizeFwoResults } from '../src/core/fwo.js';
import { getMockExperiment } from '../src/core/mockData.js';
import {
  buildConversionChartConfig,
  buildEaChartConfig,
  buildFwoOverviewChartConfig,
  buildFwoSingleChartConfig,
  buildTgChartConfig
} from '../src/utils/chartBuilders.js';
import {
  DEFAULT_VIEWPORT,
  EXPORT_HEIGHT,
  EXPORT_WIDTH,
  drawScientificChart,
  panViewport,
  zoomViewportAt
} from '../src/utils/chartRenderer.js';
import {
  buildHistoryBackupJson,
  clearMemoryStorageForTest,
  deleteExperiment,
  getStorageUsageInfo,
  importHistoryBackup,
  listExperiments,
  loadExperimentDetail,
  saveExperiment
} from '../src/utils/storage.js';

const fixturesDir = path.resolve('tests/session8-fixtures');

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL  ${name}\n`, err);
    failed += 1;
  }
}

await runTest('1. 自动识别 GB18030(GBK) 编码 CSV 并无乱码解析表头与数据', async () => {
  const bytes = fs.readFileSync(path.join(fixturesDir, '异常样本_乱码.csv'));
  const decoded = decodeTextBytes(bytes);
  assert.equal(decoded.encoding, 'GB18030');
  assert.ok(decoded.encodingNotice.includes('GB18030'));
  assert.ok(decoded.text.includes('温度(℃)'));
  assert.ok(decoded.text.includes('质量(mg)'));

  const table = await readTextFileFromBrowser(bytes, '异常样本_乱码.csv');
  assert.equal(table.detectedEncoding, 'GB18030');
  assert.equal(table.encodingWarning, null);
  assert.ok(table.headers.some(h => h.includes('温度')));
  assert.ok(table.headers.some(h => h.includes('质量')));
});

await runTest('2. 4 炉联调样本（含 Excel 切换「实验数据」工作表）全流程计算', async () => {
  const names = ['联调样本_5.csv', '联调样本_10.xlsx', '联调样本_15.csv', '联调样本_20.csv'];
  const runs = [];
  for (const name of names) {
    const buf = fs.readFileSync(path.join(fixturesDir, name));
    const rate = guessHeatingRateFromFileName(name);
    assert.ok([5, 10, 15, 20].includes(rate));
    let table;
    if (name.endsWith('.xlsx')) {
      const first = await readExcelFileFromBrowser(buf, name);
      assert.ok(first.sheetNames.includes('实验数据'));
      table = await readExcelFileFromBrowser(first.rawBytes, name, '实验数据');
    } else {
      table = await readTextFileFromBrowser(buf, name);
    }
    const tempCol = table.headers.findIndex(h => /温度|temp/i.test(h));
    const massCol = table.headers.findIndex(h => /质量|mass|tg/i.test(h));
    const ext = extractPointsFromTable(table.rows, {
      startRow: table.suggestedDataStartRow,
      tempColIndex: tempCol,
      massColIndex: massCol
    });
    assert.ok(ext.validCount > 50);
    runs.push({ name, heatingRate: rate, tempUnit: 'C', massType: 'mass_mg', rawPoints: ext.rawPoints });
  }
  const result = runFwoPipeline(runs, { alphaMin: 0.1, alphaMax: 0.9, alphaStep: 0.05 });
  assert.equal(result.ok, true);
  assert.equal(result.summary.validCount, 17);
  assert.ok(Math.abs(result.summary.meanEa - 153.87) < 0.02);
});

await runTest('3. 4 表 Excel 生成回读与带 UTF-8 BOM 的两种 CSV 导出', async () => {
  const mock = getMockExperiment();
  const result = runFwoPipeline(mock.runs, mock.config);
  const bundle = { meta: { ...mock.meta, isSimulated: true }, runs: mock.runs, config: result.config, result };
  const data = getExportData(bundle);
  assert.equal(data.dataSource, '模拟演示数据');

  const bytes = buildExcelBytes([
    { name: '实验概览与FWO结果', aoa: buildSummaryRows(data) },
    { name: '提取温度表_Tα', aoa: buildTemperatureRows(data) },
    { name: 'FWO拟合散点_Origin用', aoa: buildFitRows(data) },
    { name: '转化率曲线数据', aoa: buildCurveRows(data) }
  ]);
  const wb = XLSX.read(bytes, { type: 'array' });
  assert.deepEqual([...wb.SheetNames], ['实验概览与FWO结果', '提取温度表_Tα', 'FWO拟合散点_Origin用', '转化率曲线数据']);

  const summaryCsv = toCsv(buildSummaryRows(data));
  assert.equal(summaryCsv.charCodeAt(0), 0xFEFF);
  assert.ok(summaryCsv.includes('模拟演示数据'));

  const tempCsv = toCsv([experimentHeading(data), ...buildTemperatureRows(data)]);
  assert.equal(tempCsv.charCodeAt(0), 0xFEFF);
  assert.ok(tempCsv.includes('模拟演示数据'));
});

await runTest('4. 本地历史保存、剔除 α 保留、JSON 备份导出与完整恢复', async () => {
  clearMemoryStorageForTest();
  const mock = getMockExperiment();
  const baseRes = runFwoPipeline(mock.runs, mock.config);
  const excl = summarizeFwoResults(baseRes.rows, [0.1, 0.9]);
  const bundle = {
    meta: { ...mock.meta, title: 'Web 备份测试实验', isSimulated: true },
    runs: mock.runs,
    config: { ...baseRes.config, excludedAlphas: [0.1, 0.9] },
    result: { ...baseRes, rows: excl.rows, summary: excl.summary }
  };

  const saved = await saveExperiment(bundle, { asNew: true });
  assert.equal(saved.ok, true);
  assert.equal((await listExperiments()).length, 1);

  const usage = await getStorageUsageInfo();
  assert.equal(usage.count, 1);
  assert.ok(usage.totalBytes > 1000);

  const backupJson = await buildHistoryBackupJson();
  const deleted = await deleteExperiment(saved.id);
  assert.equal(deleted.ok, true);
  assert.equal((await listExperiments()).length, 0);

  const restored = await importHistoryBackup(backupJson);
  assert.equal(restored.ok, true);
  assert.equal(restored.imported, 1);

  const listAfter = await listExperiments();
  assert.equal(listAfter.length, 1);
  const detail = await loadExperimentDetail(listAfter[0].id);
  assert.equal(detail.ok, true);
  assert.deepEqual(detail.data.config.excludedAlphas, [0.1, 0.9]);
  assert.equal(detail.data.runs.length, 4);
  clearMemoryStorageForTest();
});

await runTest('5. Canvas 2D 纯白底 1600×1050 渲染、水印与缩放平移算法', async () => {
  const mock = getMockExperiment();
  const res = runFwoPipeline(mock.runs, mock.config);
  const bundle = { meta: { ...mock.meta, isSimulated: true }, runs: mock.runs, config: res.config, result: res };
  const configs = [
    buildTgChartConfig(bundle),
    buildConversionChartConfig(bundle),
    buildFwoOverviewChartConfig(bundle),
    buildFwoSingleChartConfig(bundle, 0.5),
    buildEaChartConfig(bundle)
  ];
  for (const cfg of configs) {
    const ops = [];
    const ctx = {
      fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '', lineJoin: '', lineCap: '',
      save: () => {}, restore: () => {},
      fillRect: (...a) => ops.push(['fillRect', ctx.fillStyle, ...a]),
      strokeRect: () => {}, beginPath: () => {}, rect: () => {}, clip: () => {},
      moveTo: () => {}, lineTo: () => {}, arc: () => {}, stroke: () => {}, fill: () => {},
      translate: () => {}, rotate: () => {}, setLineDash: () => {},
      fillText: text => ops.push(['fillText', text]),
      measureText: text => ({ width: String(text).length * 7 })
    };
    const plot = drawScientificChart(ctx, EXPORT_WIDTH, EXPORT_HEIGHT, cfg, DEFAULT_VIEWPORT);
    assert.ok(plot && plot.right > plot.left && plot.bottom > plot.top);
    assert.ok(ops.some(op => op[0] === 'fillRect' && op[1] === '#FFFFFF' && op[4] === 1600 && op[5] === 1050));
    assert.ok(ops.some(op => op[0] === 'fillText' && String(op[1]).includes('模拟演示数据')));

    const zoomed = zoomViewportAt(DEFAULT_VIEWPORT, plot, { x: (plot.left + plot.right) / 2, y: (plot.top + plot.bottom) / 2 }, 2);
    assert.equal(zoomed.zoom, 2);
    const panned = panViewport(zoomed, plot, -40, 20);
    assert.ok(panned.left >= 0 && panned.top >= 0);
  }
});

await runTest('6. 中文仪器工作簿预览、选表、列映射与 FWO 端到端计算', async () => {
  const mock = getMockExperiment();
  const instrumentHeaders = [
    '时间', '程序温度', '样品温度', '样品气体流速', '系统气体流速', '未减的重量', '基线重量', 'wt%'
  ];
  const dataSheets = mock.runs.map(({ heatingRate, rawPoints }) => {
    const headers = heatingRate === 10 ? instrumentHeaders.slice(0, -1) : instrumentHeaders;
    const firstPoint = rawPoints[0];
    const rows = rawPoints.map(({ temp, mass }) => {
      const row = [(temp - firstPoint.temp) / heatingRate, temp + 8, temp, 40, 60, mass, 0];
      if (heatingRate !== 10) row.push(heatingRate === 15 ? '' : mass / firstPoint.mass);
      return row;
    });
    return { name: `生物质 ${heatingRate} K_min`, aoa: [headers, ...rows] };
  });

  const bytes = buildExcelBytes([{ name: '说明', aoa: [['仪器导出格式'], ['同一样品四炉']] }, ...dataSheets]);
  const workbook = await inspectExcelWorkbook(bytes, '仪器原始导出.xlsx', { rateResolver: resolveSheetHeatingRate });
  assert.equal(workbook.sheets.length, 5);
  assert.equal(workbook.sheets[0].sheetName, '说明');
  assert.equal(workbook.sheets[0].hasNumericData, false);
  assert.equal(workbook.sheets[0].suggestedRate, null);
  const dataSheetsInfo = workbook.sheets.filter(sheet => sheet.hasNumericData);
  assert.deepEqual(dataSheetsInfo.map(sheet => sheet.suggestedRate), [5, 10, 15, 20]);
  assert.ok(dataSheetsInfo.every(sheet => sheet.rateSource === 'sheet'));

  const selectedNames = dataSheetsInfo.map(sheet => sheet.sheetName);
  assert.deepEqual(selectedNames, dataSheets.map(sheet => sheet.name));
  const originalRead = XLSX.read;
  const loadedSheetNames = [];
  let tables;
  try {
    XLSX.read = (input, options) => {
      const parsed = originalRead(input, options);
      loadedSheetNames.push(Object.keys(parsed.Sheets));
      return parsed;
    };
    tables = await readExcelSheetsBatch(workbook.rawBytes, workbook.fileName, selectedNames);
  } finally {
    XLSX.read = originalRead;
  }
  assert.deepEqual(loadedSheetNames, [selectedNames]);
  assert.deepEqual(tables.map(table => table.activeSheetName), selectedNames);
  assert.deepEqual(tables.map(table => table.headers.length), [8, 7, 8, 8]);
  assert.ok(tables[2].rows.slice(1).every(row => row[7] === ''));

  const runs = tables.map((table, index) => {
    assert.equal(table.rawBytes, workbook.rawBytes);
    const startRow = table.suggestedDataStartRow;
    const mapping = detectTgaColumns(table.headers, table.rows, startRow);
    assert.equal(table.headers[mapping.tempColIndex], '样品温度');
    assert.equal(table.headers[mapping.massColIndex], '未减的重量');
    assert.equal(mapping.suggestedTempUnit, 'C');
    assert.equal(mapping.suggestedMassType, 'mass_mg');
    const points = extractPointsFromTable(table.rows, { startRow, ...mapping });
    assert.equal(points.validCount, mock.runs[index].rawPoints.length);
    return {
      name: table.activeSheetName,
      heatingRate: dataSheetsInfo[index].suggestedRate,
      tempUnit: mapping.suggestedTempUnit,
      massType: mapping.suggestedMassType,
      rawPoints: points.rawPoints
    };
  });
  const result = runFwoPipeline(runs, { alphaMin: 0.1, alphaMax: 0.9, alphaStep: 0.05 });
  assert.equal(result.ok, true);
  assert.equal(result.summary.validCount, 17);
  assert.ok(Math.abs(result.summary.meanEa - 153.87) < 0.02);
});

console.log(`\nWEB 适配层验收完成：${passed} 项 PASS，${failed} 项 FAIL。`);
if (failed > 0) process.exit(1);
