const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = Number.isFinite;
const positive = value => finite(value) && value > 0;
const optionalList = (value, check) => value === undefined || (Array.isArray(value) && value.every(check));
const messages = value => optionalList(value, item => typeof item === 'string');

function validRow(row) {
  if (!object(row) || !finite(row.alpha) || typeof row.valid !== 'boolean' ||
      (row.included !== undefined && typeof row.included !== 'boolean') || (!row.valid && row.included) ||
      !messages(row.warnings)) return false;
  if (row.status !== undefined && !['ok', 'warning', 'error'].includes(row.status)) return false;
  if (row.valid && !(positive(row.eaKjMol) && finite(row.r2) && row.r2 >= 0 && row.r2 <= 1)) return false;
  return [row.eaKjMol, row.r2, row.slope, row.intercept].every(v => v == null || finite(v)) &&
    optionalList(row.temperaturesK, p => object(p) && positive(p.heatingRate) &&
      (p.tempK == null || positive(p.tempK)) && (p.tempC == null || finite(p.tempC)) && messages(p.warnings)) &&
    optionalList(row.fitPoints, p => object(p) && positive(p.heatingRate) && positive(p.x1000OverT) && finite(p.yLgBeta));
}

export function backupRecordError(entry) {
  if (!object(entry) || !object(entry.meta) || !object(entry.config) || !object(entry.result)) return '缺少实验、参数或结果';
  const { runs, config, result } = entry;
  if (!Array.isArray(runs) || runs.length < 3 || !runs.every(run => object(run) && positive(run.heatingRate) &&
      ['C', 'K'].includes(run.tempUnit) && ['mass_mg', 'tg_percent', 'loss_percent'].includes(run.massType) &&
      Array.isArray(run.rawPoints) && run.rawPoints.length >= 5 && run.rawPoints.every(p => object(p) && finite(p.temp) && finite(p.mass))) ||
      new Set(runs.map(run => run.heatingRate)).size !== runs.length) return '实验数据、升温速率、单位或原始测点无效';
  if (![config.alphaMin, config.alphaMax, config.alphaStep, config.r2WarningThreshold].every(v => v === undefined || finite(v)) ||
      (config.alphaMin !== undefined && !(config.alphaMin > 0 && config.alphaMin < 1)) ||
      (config.alphaMax !== undefined && !(config.alphaMax > 0 && config.alphaMax < 1)) ||
      config.alphaMin >= config.alphaMax || config.alphaStep <= 0 ||
      config.r2WarningThreshold < 0 || config.r2WarningThreshold > 1) return '转化率范围、步长或 R² 参数无效';
  const rates = new Set(runs.map(r => r.heatingRate));
  if (result.heatingRates !== undefined && (!Array.isArray(result.heatingRates) ||
      result.heatingRates.length !== rates.size || new Set(result.heatingRates).size !== rates.size ||
      !result.heatingRates.every(r => rates.has(r)))) return '结果与原始实验数据升温速率不符';
  const range = config.tempRange;
  if (!optionalList(config.excludedAlphas, finite) || !optionalList(result.config?.excludedAlphas, finite) ||
      (range != null && (!object(range) ||
      ![range.minC, range.maxC].every(v => v === undefined || finite(v)) || range.minC > range.maxC))) return '温区或排除列表无效';
  const { rows, summary } = result;
  if (!Array.isArray(rows) || !rows.length || !rows.every(validRow) || new Set(rows.map(r => r.alpha)).size !== rows.length ||
      !optionalList(result.alphaList, finite) || !messages(result.warnings) || !messages(result.errors) ||
      !optionalList(result.convertedCurves, c => object(c) && object(c.meta) && messages(c.warnings) && messages(c.errors) &&
        Array.isArray(c.points) && c.points.every(p => object(p) && finite(p.tempC) && positive(p.tempK) && finite(p.alpha)))) return '结果行、拟合点或曲线数据无效';
  const excluded = new Set((config.excludedAlphas || []).map(a => Math.round(a * 10000)));
  const included = rows.filter(r => r.valid && (r.included ?? !excluded.has(Math.round(r.alpha * 10000)))).length;
  if (!object(summary) || summary.totalCount !== rows.length || summary.validCount !== rows.filter(r => r.valid).length ||
      summary.includedCount !== included || ![summary.meanEa, summary.stdEa, summary.minEa, summary.maxEa, summary.meanR2].every(v => v == null || finite(v)) ||
      (included && ![summary.meanEa, summary.meanR2].every(finite))) return '结果行与汇总计数或均值不符';
  return '';
}
