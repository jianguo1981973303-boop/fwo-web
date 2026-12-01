const GAS_CONSTANT = 8.314;
const DOYLE_COEFFICIENT = 0.4567;
const CELSIUS_OFFSET = 273.15;

function linearRegression(xs, ys) {
  const failed = { ok: false, slope: null, intercept: null, r2: null, predictedYs: [] };
  if (!Array.isArray(xs) || !Array.isArray(ys) || xs.length < 2 ||
      xs.length !== ys.length || !xs.every(Number.isFinite) || !ys.every(Number.isFinite)) {
    return failed;
  }

  const n = xs.length;
  // 计算相对首点的均值，再对偏差做回归，避免从两个大平方和中相减。
  const meanX = xs.reduce((sum, x) => sum + (x - xs[0]) / n, 0);
  const meanY = ys.reduce((sum, y) => sum + (y - ys[0]) / n, 0);
  let sumXX = 0;
  let sumXY = 0;
  let sumYY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = (xs[i] - xs[0]) - meanX;
    const dy = (ys[i] - ys[0]) - meanY;
    sumXX += dx * dx;
    sumXY += dx * dy;
    sumYY += dy * dy;
  }
  if (!(sumXX > 0) || ![sumXX, sumXY, sumYY].every(Number.isFinite)) return failed;

  const slope = sumXY / sumXX;
  const intercept = (ys[0] + meanY) - slope * (xs[0] + meanX);
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) return failed;

  const predictedYs = [];
  let sumResiduals = 0;
  for (let i = 0; i < n; i += 1) {
    const fittedDeviation = slope * ((xs[i] - xs[0]) - meanX);
    const residual = ((ys[i] - ys[0]) - meanY) - fittedDeviation;
    sumResiduals += residual * residual;
    predictedYs.push(ys[0] + (meanY + fittedDeviation));
  }
  // 所有 y 相同且完全拟合时，约定 R² 为 1。
  const r2 = sumYY === 0 ? 1 : Math.max(0, Math.min(1, 1 - sumResiduals / sumYY));
  return { ok: true, slope, intercept, r2, predictedYs };
}

function fitFwoAtAlpha(alpha, rateTempPairs, r2WarningThreshold = 0.95) {
  const row = {
    alpha, valid: false, temperaturesK: [], fitPoints: [],
    slope: null, intercept: null, r2: null, eaKjMol: null, equation: '',
    status: 'error', warnings: [], included: false
  };
  const usedRates = new Set();
  let hasInvalidInput = !Number.isFinite(alpha);
  let hasWarning = !hasInvalidInput && (alpha < -0.02 || alpha > 1.02);
  if (hasInvalidInput) row.warnings.push('转化率 α 必须为有限数字。');
  if (hasWarning) row.warnings.push('转化率 α 超出 [-0.02, 1.02]。');

  const pairs = Array.isArray(rateTempPairs) ? rateTempPairs : [];
  for (const pair of pairs) {
    const { heatingRate, tempK, tempC, valid, interpolated, multiCross, warnings } = pair || {};
    const messages = Array.isArray(warnings) ? warnings.slice() : [];
    const validRate = Number.isFinite(heatingRate) && heatingRate > 0;
    const x = Number.isFinite(tempK) && tempK > 0 ? 1000 / tempK : NaN;
    const validTemp = Number.isFinite(x);
    const pointValid = valid !== false && validRate && validTemp;

    if (!validRate) {
      hasInvalidInput = true;
      messages.push('升温速率必须为有限正数。');
    } else if (usedRates.has(heatingRate)) {
      hasInvalidInput = true;
      messages.push('升温速率重复。');
    } else {
      usedRates.add(heatingRate);
    }
    if (tempK != null && !validTemp) {
      hasInvalidInput = true;
      messages.push('拟合温度必须为可计算倒数的正开尔文温度。');
    }
    if (multiCross === true && messages.length === 0) messages.push('曲线多次跨越目标 α。');
    if (!pointValid && messages.length === 0) messages.push('缺少有效的提取温度。');

    const rateLabel = validRate ? `β = ${heatingRate} K/min` : '无效升温速率';
    for (const message of messages) row.warnings.push(`${rateLabel}：${message}`);
    if (multiCross === true || (pointValid && messages.length > 0)) hasWarning = true;

    row.temperaturesK.push({
      heatingRate: Number.isFinite(heatingRate) ? heatingRate : null,
      tempK: pointValid ? tempK : null,
      tempC: pointValid ? (Number.isFinite(tempC) ? tempC : tempK - CELSIUS_OFFSET) : null,
      valid: pointValid,
      interpolated: interpolated === true,
      multiCross: multiCross === true,
      warnings: messages
    });
    if (pointValid) {
      row.fitPoints.push({ heatingRate, x1000OverT: x, yLgBeta: Math.log10(heatingRate) });
    }
  }

  if (row.fitPoints.length < 3) row.warnings.push('FWO 拟合至少需要 3 组有效温度和升温速率。');
  if (hasInvalidInput || row.fitPoints.length < 3) return row;

  const fit = linearRegression(
    row.fitPoints.map(point => point.x1000OverT),
    row.fitPoints.map(point => point.yLgBeta)
  );
  if (!fit.ok) {
    row.warnings.push('提取温度缺少足够的差异，无法进行线性拟合。');
    return row;
  }

  row.slope = fit.slope;
  row.intercept = fit.intercept;
  row.r2 = fit.r2;
  const sign = fit.intercept < 0 ? '-' : '+';
  row.equation = `lg β = ${fit.slope.toFixed(4)} × (1000/T) ${sign} ${Math.abs(fit.intercept).toFixed(4)}`;
  // x 采用 1000/T，斜率中的 1000 同时完成 J 到 kJ 的换算。
  const energy = -fit.slope * GAS_CONSTANT / DOYLE_COEFFICIENT;
  if (!Number.isFinite(energy)) {
    row.warnings.push('拟合的表观活化能超出可计算范围。');
    return row;
  }
  row.eaKjMol = energy;
  if (energy <= 0) {
    row.warnings.push('表观活化能必须大于 0 kJ/mol。');
    return row;
  }

  if (fit.r2 < r2WarningThreshold) {
    hasWarning = true;
    row.warnings.push(`R² = ${fit.r2} 低于预警阈值 ${r2WarningThreshold}。`);
  }
  row.valid = true;
  row.included = true;
  row.status = hasWarning ? 'warning' : 'ok';
  return row;
}

function summarizeFwoResults(rows, excludedAlphas = []) {
  // α 采用四位小数，按同一精度匹配勾选状态。
  const excluded = new Set(excludedAlphas.map(alpha => Math.round(alpha * 10000)));
  const updatedRows = rows.map(row => ({
    ...row,
    included: row.valid && !excluded.has(Math.round(row.alpha * 10000))
  }));
  const included = updatedRows.filter(row => row.included);
  const count = included.length;
  const summary = {
    meanEa: null, stdEa: null, minEa: null, maxEa: null, meanR2: null,
    totalCount: rows.length,
    validCount: rows.filter(row => row.valid).length,
    includedCount: count,
    warningCount: rows.filter(row => row.status === 'warning').length,
    errorCount: rows.filter(row => row.status === 'error').length
  };

  if (count > 0) {
    let meanEa = 0;
    let meanR2 = 0;
    let minEa = Infinity;
    let maxEa = -Infinity;
    for (let i = 0; i < count; i += 1) {
      const { eaKjMol, r2 } = included[i];
      meanEa += (eaKjMol - meanEa) / (i + 1);
      meanR2 += (r2 - meanR2) / (i + 1);
      minEa = Math.min(minEa, eaKjMol);
      maxEa = Math.max(maxEa, eaKjMol);
    }
    const variance = included.reduce((sum, row) => sum + (row.eaKjMol - meanEa) ** 2 / count, 0);
    summary.meanEa = meanEa;
    summary.stdEa = Math.sqrt(variance);
    summary.minEa = minEa;
    summary.maxEa = maxEa;
    summary.meanR2 = meanR2;
  }
  return { rows: updatedRows, summary };
}

export { linearRegression, fitFwoAtAlpha, summarizeFwoResults };
