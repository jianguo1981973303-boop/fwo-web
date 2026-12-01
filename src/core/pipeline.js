import { processCurveConversion } from './conversion.js';
import { generateAlphaList, extractTemperaturesForCurve } from './interpolation.js';
import { fitFwoAtAlpha, summarizeFwoResults } from './fwo.js';

function runFwoPipeline(runs, config = {}) {
  const {
    alphaMin = 0.1, alphaMax = 0.9, alphaStep = 0.05,
    tempRange = null, r2WarningThreshold = 0.95, excludedAlphas = []
  } = config || {};
  const runList = Array.isArray(runs) ? runs : [];
  const result = {
    ok: false,
    method: 'FWO',
    isSimulated: runList.some(run => run && run.isSimulated === true),
    errors: [],
    warnings: [],
    config: {
      alphaMin, alphaMax, alphaStep,
      tempRange: tempRange && typeof tempRange === 'object' && !Array.isArray(tempRange)
        ? { ...tempRange } : tempRange,
      r2WarningThreshold,
      excludedAlphas: Array.isArray(excludedAlphas) ? excludedAlphas.slice() : excludedAlphas
    },
    heatingRates: [],
    convertedCurves: [],
    alphaList: [],
    rows: [],
    summary: summarizeFwoResults([]).summary
  };

  if (runList.length < 3) result.errors.push('FWO 至少需要 3 组不同的升温速率。');
  const rates = Array.from(runList, run => run && run.heatingRate);
  if (rates.some(rate => !Number.isFinite(rate) || rate <= 0)) {
    result.errors.push('各组升温速率必须为有限正数，单位为 K/min。');
  } else if (new Set(rates).size !== rates.length) {
    result.errors.push('升温速率重复，每组 β 必须不同。');
  }
  if (!Number.isFinite(r2WarningThreshold) || r2WarningThreshold < 0 || r2WarningThreshold > 1) {
    result.errors.push('R² 预警阈值必须为 0 至 1 之间的有限数字。');
  }
  if (!Array.isArray(excludedAlphas) || !Array.from(excludedAlphas).every(Number.isFinite)) {
    result.errors.push('排除的 α 必须是有限数字组成的数组。');
  }
  const alphaGrid = generateAlphaList(alphaMin, alphaMax, alphaStep);
  result.errors.push(...alphaGrid.errors);
  result.alphaList = alphaGrid.alphas;
  if (result.errors.length) return result;

  const sortedRuns = runList.slice().sort((first, second) => first.heatingRate - second.heatingRate);
  result.heatingRates = sortedRuns.map(run => run.heatingRate);
  result.convertedCurves = sortedRuns.map(run => {
    const curve = processCurveConversion(run, { tempRange });
    const label = run.name ? `${run.name}（${run.heatingRate} K/min）` : `${run.heatingRate} K/min`;
    for (const error of curve.errors) result.errors.push(`${label}：${error}`);
    for (const warning of curve.warnings) result.warnings.push(`${label}：${warning}`);
    return curve;
  });
  if (result.errors.length) return result;

  const extracted = result.convertedCurves.map(curve => extractTemperaturesForCurve(curve, result.alphaList));
  const rows = result.alphaList.map((alpha, alphaIndex) => {
    const pairs = extracted.map((curve, runIndex) => ({
      ...curve[alphaIndex],
      heatingRate: result.heatingRates[runIndex]
    }));
    const row = fitFwoAtAlpha(alpha, pairs, r2WarningThreshold);
    for (const warning of row.warnings) result.warnings.push(`α = ${alpha}，${warning}`);
    return row;
  });
  const calculated = summarizeFwoResults(rows, result.config.excludedAlphas);
  result.rows = calculated.rows;
  result.summary = calculated.summary;
  result.ok = result.summary.validCount > 0;
  if (!result.ok) result.errors.push('所有转化率点均未得到有效的 FWO 拟合。');
  return result;
}

export { runFwoPipeline };
