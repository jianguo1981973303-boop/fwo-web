import { adaptWebResult } from './webResult.js';
import { buildExcelBlob } from './excelAdapter.js';

const STATUS_LABELS = new Map([['ok', '正常'], ['warning', '预警'], ['error', '错误']]);

function getExportData(bundle) {
  const { meta = {}, result, runs = [] } = bundle || {};
  if (!result || !Array.isArray(result.rows)) throw new Error('请先完成 FWO 计算再导出。');

  const rates = [result.heatingRates, meta.heatingRates].find(list => Array.isArray(list) && list.length);
  const isSimulated = meta.isSimulated === true || result.isSimulated === true ||
    runs.some(run => run && run.isSimulated === true);
  const adapted = adaptWebResult(result, bundle.config, rates || runs.map(run => run.heatingRate));
  return {
    meta,
    result: adapted,
    config: adapted.config,
    title: meta.title || '未命名实验',
    dataSource: isSimulated ? '模拟演示数据' : '真实实验数据',
    heatingRates: rates || runs.map(run => run.heatingRate).filter(Number.isFinite)
  };
}

function numberCell(value) {
  return Number.isFinite(value) ? value : '';
}

function experimentHeading(data) {
  return ['实验名称', data.title, '数据来源', data.dataSource];
}

function buildSummaryRows(data) {
  const { meta, result, config, heatingRates } = data;
  const summary = result.summary || {};
  const range = config.tempRange || {};
  const meanEa = numberCell(summary.meanEa);
  const stdEa = numberCell(summary.stdEa);
  const rows = [
    experimentHeading(data),
    ['样品名称', meta.sampleName || ''],
    ['混合配比', meta.mixRatio == null ? '' : meta.mixRatio],
    ['升温速率 β (K/min)', heatingRates.join('、')],
    ['转化率下限 α min', numberCell(config.alphaMin)],
    ['转化率上限 α max', numberCell(config.alphaMax)],
    ['转化率步长 Δα', numberCell(config.alphaStep)],
    ['计算温区下限 (℃)', numberCell(range.minC)],
    ['计算温区上限 (℃)', numberCell(range.maxC)],
    ['R² 预警阈值', numberCell(config.r2WarningThreshold)],
    ['排除的 α', (config.excludedAlphas || []).join('、')],
    ['平均活化能 Ēα ± 标准差 (kJ/mol)', meanEa, meanEa !== '' && stdEa !== '' ? '±' : '', stdEa],
    ['平均 R²', numberCell(summary.meanR2)],
    ['纳入均值点数', numberCell(summary.includedCount)],
    [],
    ['转化率 α', '活化能 Eα (kJ/mol)', 'R²', '斜率 k', '截距 C', '拟合方程', '纳入均值', '状态', '预警', '参与组数', '总组数']
  ];

  for (const row of result.rows) {
    rows.push([
      numberCell(row.alpha), numberCell(row.eaKjMol), numberCell(row.r2),
      numberCell(row.slope), numberCell(row.intercept), row.equation || '',
      row.included ? '是' : '否', STATUS_LABELS.get(row.status) || row.status || '',
      (row.warnings || []).join('\n'), numberCell(row.usedCount), numberCell(row.totalRuns)
    ]);
  }
  return rows;
}

function buildTemperatureRows({ result, heatingRates }) {
  const heading = ['转化率 α'];
  for (const rate of heatingRates) {
    heading.push(`β=${rate} K/min · T(K)`, `β=${rate} K/min · t(℃)`);
  }
  const rows = [heading];

  for (const row of result.rows) {
    const temperatures = new Map((row.temperaturesK || []).map(point => [point.heatingRate, point]));
    const cells = [numberCell(row.alpha)];
    for (const rate of heatingRates) {
      const point = temperatures.get(rate);
      if (point && point.valid !== false) {
        cells.push(numberCell(point.tempK), numberCell(point.tempC));
      } else {
        cells.push('', '');
      }
    }
    rows.push(cells);
  }
  return rows;
}

function buildFitRows({ result }) {
  const rows = [['转化率 α', '升温速率 β (K/min)', '1000/T (K^-1)', 'lg β']];
  for (const row of result.rows) {
    for (const point of row.fitPoints || []) {
      rows.push([
        numberCell(row.alpha), numberCell(point.heatingRate),
        numberCell(point.x1000OverT), numberCell(point.yLgBeta)
      ]);
    }
  }
  return rows;
}

function buildCurveRows({ result }) {
  const rows = [['升温速率 β (K/min)', '实验数据', '温度 (℃)', '温度 (K)', '原始质量', 'TG (%)', '转化率 α']];
  for (const curve of result.convertedCurves || []) {
    const meta = curve.meta || {};
    for (const point of curve.points || []) {
      rows.push([
        numberCell(meta.heatingRate), meta.name || '', numberCell(point.tempC), numberCell(point.tempK),
        numberCell(point.rawMass), numberCell(point.tgPercent), numberCell(point.alpha)
      ]);
    }
  }
  return rows;
}

function toCsv(rows) {
  const lines = rows.map(row => row.map(value => {
    const text = String(value == null ? '' : value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function makeFileName(data, label, extension) {
  const name = String(data.meta.sampleName || data.title)
    .replace(/[<>:"/\\|?*#%\u0000-\u001F\u007F]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const sample = Array.from(name).slice(0, 40).join('') || '实验';
  const date = new Date();
  const pad = value => String(value).padStart(2, '0');
  const ymd = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const hm = `${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `${sample}_${label}_${ymd}_${hm}.${extension}`;
}

function triggerBrowserDownload(blob, fileName) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return { blob, fileName };
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { blob, fileName };
}

function exportToExcel(experimentBundle) {
  const data = getExportData(experimentBundle);
  const sheets = [
    { name: '实验概览与FWO结果', aoa: buildSummaryRows(data) },
    { name: '提取温度表_Tα', aoa: buildTemperatureRows(data) },
    { name: 'FWO拟合散点_Origin用', aoa: buildFitRows(data) },
    { name: '转化率曲线数据', aoa: buildCurveRows(data) }
  ];
  const blob = buildExcelBlob(sheets);
  const fileName = makeFileName(data, 'FWO结果', 'xlsx');
  return triggerBrowserDownload(blob, fileName);
}

function exportFwoSummaryCsv(experimentBundle) {
  const data = getExportData(experimentBundle);
  const csv = toCsv(buildSummaryRows(data));
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const fileName = makeFileName(data, 'FWO汇总', 'csv');
  return triggerBrowserDownload(blob, fileName);
}

function exportTemperatureCsv(experimentBundle) {
  const data = getExportData(experimentBundle);
  const csv = toCsv([experimentHeading(data), ...buildTemperatureRows(data)]);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const fileName = makeFileName(data, '提取温度表', 'csv');
  return triggerBrowserDownload(blob, fileName);
}

export {
  getExportData,
  experimentHeading,
  buildSummaryRows,
  buildTemperatureRows,
  buildFitRows,
  buildCurveRows,
  toCsv,
  triggerBrowserDownload,
  exportToExcel,
  exportFwoSummaryCsv,
  exportTemperatureCsv
};
