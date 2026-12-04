import { summarizeFwoResults } from '../core/fwo.js';

export function formatAlpha(alpha) {
  return Number.isFinite(alpha) ? alpha.toFixed(4).replace(/(\.\d{2}\d*?)0+$/, '$1') : '—';
}

function countParticipants(row, rates) {
  if (!Array.isArray(rates) || !rates.length || !rates.every(rate => Number.isFinite(rate) && rate > 0)) return null;
  const expected = new Set(rates);
  if (expected.size !== rates.length) return null;
  const points = row.fitPoints;
  if (Array.isArray(points) && points.length > 0 &&
      points.every(p => expected.has(p?.heatingRate) && Number.isFinite(p.x1000OverT) && p.x1000OverT > 0 && Number.isFinite(p.yLgBeta)) &&
      new Set(points.map(p => p.heatingRate)).size === points.length) return points.length;
  const temps = row.temperaturesK;
  if (!Array.isArray(temps) || temps.length !== expected.size ||
      !temps.every(p => expected.has(p?.heatingRate)) || new Set(temps.map(p => p.heatingRate)).size !== temps.length) return null;
  // 旧记录可能只保存了 β 占位符。缺少温度时，只有明确的无效标记才能证明该组数据未参与。
  if (temps.some(p => p.valid !== false && !(Number.isFinite(p.tempK) && p.tempK > 0))) return null;
  return temps.filter(p => p.valid !== false).length;
}

export function adaptWebResult(result, config = result?.config, rates = result?.heatingRates) {
  if (!Array.isArray(result?.rows)) return result;
  const excluded = new Set();
  for (const values of [result.config?.excludedAlphas, config?.excludedAlphas]) {
    if (Array.isArray(values)) values.filter(Number.isFinite).forEach(alpha => excluded.add(alpha));
  }
  const rows = result.rows.map(row => {
    const used = countParticipants(row, rates);
    const total = used === null ? null : rates.length;
    const valid = row.valid === true && row.status !== 'error' && Number.isFinite(row.eaKjMol) &&
      row.eaKjMol > 0 && (used === null || used >= 3);
    const partial = used !== null && used < total;
    const status = !valid ? 'error' : partial || row.status === 'warning' ? 'warning' : 'ok';
    if (valid && row.included === false) excluded.add(row.alpha);
    return { ...row, valid, status, usedCount: used, totalRuns: total };
  });
  const excludedAlphas = [...excluded];
  const calculated = summarizeFwoResults(rows, excludedAlphas);
  return { ...result, ...calculated, config: { ...result.config, ...config, excludedAlphas } };
}
