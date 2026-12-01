const COLORS = [
  '#1d4f91', '#b54a14', '#0c756e', '#88469d', '#976100', '#2877b5',
  '#a62752', '#4f6b25', '#5749b1', '#147a9b', '#865331', '#596579'
];
const MAX_CURVE_POINTS = 600;
const SIMULATION_WATERMARK = '模拟演示数据，非真实实验结果';
const MASS_LABELS = {
  mass_mg: '样品质量 m (mg)',
  tg_percent: '剩余质量 TG (%)',
  loss_percent: '失重率 (%)'
};

function arrayOf(value) {
  return Array.isArray(value) ? value : [];
}

function resultOf(bundle) {
  return bundle && bundle.result || {};
}

function withWatermark(bundle, config) {
  if (bundle && bundle.meta && bundle.meta.isSimulated === true) config.watermark = SIMULATION_WATERMARK;
  return config;
}

function alphaKey(alpha) {
  return Math.round(alpha * 10000);
}

function alphaLabel(alpha) {
  return Number.isFinite(alpha) ? alpha.toFixed(4).replace(/(\.\d{2}\d*?)0+$/, '$1') : '—';
}

function decimalLabel(value, places) {
  return Number.isFinite(value) ? value.toFixed(places) : '—';
}

function mapPoints(source, xValue, yValue) {
  const points = [];
  for (const item of arrayOf(source)) {
    if (!item) continue;
    const x = xValue(item);
    const y = yValue(item);
    if (Number.isFinite(x) && Number.isFinite(y)) points.push({ x, y });
  }
  return points;
}

function downsampleCurve(points) {
  if (points.length <= MAX_CURVE_POINTS) return points;

  // 等间隔划分原始点。每组选出与上一点和下一组中心形成最大三角形的点。
  const last = points.length - 1;
  const buckets = MAX_CURVE_POINTS - 2;
  const bucketStart = index => index < buckets
    ? 1 + Math.floor(index * (last - 1) / buckets)
    : Math.min(last + index - buckets, points.length);
  const sampled = [points[0]];
  let previous = points[0];
  for (let bucket = 0; bucket < buckets; bucket += 1) {
    const start = bucketStart(bucket);
    const end = bucketStart(bucket + 1);
    const nextEnd = bucketStart(bucket + 2);
    let sumX = 0;
    let sumY = 0;
    for (let index = end; index < nextEnd; index += 1) {
      sumX += points[index].x;
      sumY += points[index].y;
    }
    const meanX = sumX / (nextEnd - end);
    const meanY = sumY / (nextEnd - end);
    let selected = points[start];
    let largestArea = -1;
    for (let index = start; index < end; index += 1) {
      const point = points[index];
      const area = Math.abs((previous.x - meanX) * (point.y - previous.y) -
        (previous.x - point.x) * (meanY - previous.y));
      if (area > largestArea) {
        selected = point;
        largestArea = area;
      }
    }
    sampled.push(selected);
    previous = selected;
  }
  sampled.push(points[last]);
  return sampled;
}

function convertedCurves(bundle) {
  return arrayOf(resultOf(bundle).convertedCurves).filter(curve => curve && Array.isArray(curve.points));
}

function temperatureSeries(curves, yValue) {
  return curves.map((curve, index) => {
    const { heatingRate, name } = curve.meta || {};
    return {
      name: Number.isFinite(heatingRate) ? heatingRate + ' K/min' : name || '炉次 ' + (index + 1),
      type: 'line',
      color: COLORS[index % COLORS.length],
      points: downsampleCurve(mapPoints(curve.points, point => point.tempC, yValue))
    };
  });
}

function tgMassType(bundle, curves) {
  const runs = arrayOf(bundle && bundle.runs).filter(Boolean);
  const fromRuns = new Map(runs.map(run => [run.heatingRate, run.massType]));
  const types = new Set(curves.map(curve => {
    const meta = curve.meta || {};
    return meta.massType || fromRuns.get(meta.heatingRate);
  }));
  if (types.size === 1 && types.has('mass_mg')) return 'mass_mg';
  if (types.size === 1 && types.has('loss_percent')) return 'loss_percent';
  return 'tg_percent';
}

function buildTgChartConfig(experimentBundle) {
  const curves = convertedCurves(experimentBundle);
  const massType = tgMassType(experimentBundle, curves);
  // 混合质量类型统一用核心模块换算后的剩余质量百分比。
  const yValue = massType === 'tg_percent' ? point => point.tgPercent : point => point.rawMass;
  return withWatermark(experimentBundle, {
    title: '热重 TG 曲线',
    xLabel: '温度 T (°C)',
    yLabel: MASS_LABELS[massType],
    series: temperatureSeries(curves, yValue)
  });
}

function buildConversionChartConfig(experimentBundle) {
  return withWatermark(experimentBundle, {
    title: '转化率曲线',
    xLabel: '温度 T (°C)',
    yLabel: '转化率 α',
    yRange: [0, 1],
    series: temperatureSeries(convertedCurves(experimentBundle), point => point.alpha)
  });
}

function fitScatter(row) {
  return mapPoints(row && row.fitPoints, point => point.x1000OverT, point => point.yLgBeta);
}

function xExtent(points) {
  let min = Infinity;
  let max = -Infinity;
  for (const point of points) {
    min = Math.min(min, point.x);
    max = Math.max(max, point.x);
  }
  return [min, max];
}

function fitLine(row, points, extension) {
  if (!row || row.valid !== true || !Number.isFinite(row.slope) || !Number.isFinite(row.intercept)) return [];
  const [min, max] = xExtent(points);
  if (!(max > min)) return [];
  const margin = (max - min) * extension;
  const ends = [min - margin, max + margin].map(x => ({ x, y: row.slope * x + row.intercept }));
  return ends.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)) ? ends : [];
}

function representativeRows(rows) {
  const buckets = new Map();
  for (const row of rows) {
    const target = Math.round(row.alpha * 10) / 10;
    const best = buckets.get(target);
    if (!best || Math.abs(row.alpha - target) < Math.abs(best.alpha - target)) buckets.set(target, row);
  }
  return Array.from(buckets.values());
}

function buildFwoOverviewChartConfig(experimentBundle, selectedAlphas) {
  const rows = arrayOf(resultOf(experimentBundle).rows)
    .filter(row => row && row.valid === true && Number.isFinite(row.alpha))
    .sort((first, second) => first.alpha - second.alpha);
  let selected;
  if (Array.isArray(selectedAlphas)) {
    const keys = new Set(selectedAlphas.filter(Number.isFinite).map(alphaKey));
    selected = rows.filter(row => keys.has(alphaKey(row.alpha)));
  } else {
    selected = representativeRows(rows);
  }

  const series = [];
  selected.forEach((row, index) => {
    const points = fitScatter(row);
    const line = fitLine(row, points, 0);
    if (!line.length) return;
    const name = 'α = ' + alphaLabel(row.alpha);
    const color = COLORS[index % COLORS.length];
    series.push({ name, type: 'scatter', color, points });
    series.push({ name, type: 'line', color, points: line });
  });
  return withWatermark(experimentBundle, {
    title: 'FWO 拟合总览',
    xLabel: '1000/T (K⁻¹)',
    yLabel: 'lg β',
    series
  });
}

function fitEquation(row) {
  if (row.equation) return row.equation;
  const sign = row.intercept < 0 ? ' − ' : ' + ';
  return 'lg β = ' + decimalLabel(row.slope, 4) + ' × (1000/T)' + sign +
    decimalLabel(Math.abs(row.intercept), 4);
}

function buildFwoSingleChartConfig(experimentBundle, targetAlpha) {
  const row = arrayOf(resultOf(experimentBundle).rows)
    .find(entry => entry && alphaKey(entry.alpha) === alphaKey(targetAlpha));
  const points = fitScatter(row);
  const line = fitLine(row, points, 0.08);
  const hasFit = line.length > 0;
  const color = COLORS[0];
  const series = [];
  if (points.length) series.push({ name: '实验散点', type: 'scatter', color, points });
  if (hasFit) series.push({ name: '拟合直线', type: 'line', color, points: line });

  const annotations = [
    '转化率 α = ' + alphaLabel(row ? row.alpha : targetAlpha),
    hasFit ? fitEquation(row) : '暂无有效拟合方程',
    'R² = ' + decimalLabel(hasFit ? row.r2 : null, 4),
    'Eα = ' + decimalLabel(hasFit ? row.eaKjMol : null, 2) + ' kJ/mol'
  ];
  const warning = arrayOf(row && row.warnings).find(message => typeof message === 'string' && message.trim());
  if (warning) annotations.push('预警：' + warning);
  else if (row && row.status === 'warning') annotations.push('预警：该转化率的拟合结果需复核。');
  else if (!row) annotations.push('未找到该转化率的计算结果。');

  return withWatermark(experimentBundle, {
    title: 'FWO 单 α 拟合',
    xLabel: '1000/T (K⁻¹)',
    yLabel: 'lg β',
    series,
    annotations
  });
}

function energyStatistics(points) {
  const meanEa = points.reduce((sum, point) => sum + point.y / points.length, 0);
  const variance = points.reduce((sum, point) => sum + (point.y - meanEa) ** 2 / points.length, 0);
  return { meanEa, stdEa: Math.sqrt(variance) };
}

function buildEaChartConfig(experimentBundle) {
  const { rows, summary = {} } = resultOf(experimentBundle);
  const exclusions = experimentBundle && experimentBundle.config && experimentBundle.config.excludedAlphas;
  // 最新勾选状态以配置为准。历史记录缺少配置时使用已保存的 included 状态。
  const excludedKeys = Array.isArray(exclusions) ? new Set(exclusions.map(alphaKey)) : null;
  const included = [];
  const excluded = [];
  let summaryMatchesSelection = true;
  const validRows = arrayOf(rows)
    .filter(row => row && row.valid === true && Number.isFinite(row.alpha) && Number.isFinite(row.eaKjMol))
    .sort((first, second) => first.alpha - second.alpha);

  for (const row of validRows) {
    const wasIncluded = row.included !== false;
    const isIncluded = excludedKeys ? !excludedKeys.has(alphaKey(row.alpha)) : wasIncluded;
    if (isIncluded !== wasIncluded) summaryMatchesSelection = false;
    const points = isIncluded ? included : excluded;
    points.push({ x: row.alpha, y: row.eaKjMol });
  }

  const series = [];
  if (included.length) series.push({ name: '纳入均值', type: 'line-scatter', color: COLORS[0], points: included });
  if (excluded.length) {
    series.push({ name: '已剔除', type: 'scatter', color: '#64748b', hollow: true, points: excluded });
  }

  const config = {
    title: '表观活化能曲线',
    xLabel: '转化率 α',
    yLabel: '表观活化能 Eα (kJ·mol⁻¹)',
    series,
    annotations: ['暂无纳入均值的有效 α 点。']
  };
  if (validRows.length) {
    const min = validRows[0].alpha;
    const max = validRows[validRows.length - 1].alpha;
    const margin = min === max ? 0.05 : (max - min) * 0.05;
    config.xRange = [Math.max(0, min - margin), Math.min(1, max + margin)];
  }
  if (included.length) {
    const { meanEa, stdEa } = summaryMatchesSelection && summary &&
      Number.isFinite(summary.meanEa) && Number.isFinite(summary.stdEa)
      ? summary : energyStatistics(included);
    config.annotations = ['Ēα = ' + decimalLabel(meanEa, 2) + ' ± ' + decimalLabel(stdEa, 2) + ' kJ/mol'];
    series.push({
      name: '平均活化能',
      type: 'dashed-line',
      color: '#bd3037',
      points: config.xRange.map(x => ({ x, y: meanEa }))
    });
  }
  return withWatermark(experimentBundle, config);
}

export {
  buildTgChartConfig,
  buildConversionChartConfig,
  buildFwoOverviewChartConfig,
  buildFwoSingleChartConfig,
  buildEaChartConfig
};
