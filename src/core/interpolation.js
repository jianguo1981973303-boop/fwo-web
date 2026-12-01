const ALPHA_SCALE = 10000;
const CELSIUS_OFFSET = 273.15;

function generateAlphaList(alphaMin = 0.1, alphaMax = 0.9, alphaStep = 0.05) {
  const errors = [];
  const alphas = [];
  if (!Number.isFinite(alphaMin) || !Number.isFinite(alphaMax) ||
      !(0 < alphaMin && alphaMin < alphaMax && alphaMax < 1)) {
    errors.push('转化率范围必须满足 0 < 起始 α < 终止 α < 1。');
  }
  if (!Number.isFinite(alphaStep) || Math.round(alphaStep * ALPHA_SCALE) <= 0) {
    errors.push('转化率步长必须为正数，且保留 4 位小数后仍大于 0。');
  }
  if (errors.length) return { ok: false, errors, alphas };

  const roundedMin = Math.round(alphaMin * ALPHA_SCALE);
  const roundedMax = Math.round(alphaMax * ALPHA_SCALE);
  if (roundedMin === 0 || roundedMax === ALPHA_SCALE || roundedMin === roundedMax) {
    errors.push('转化率上下限保留 4 位小数后必须不同，且均在 0 与 1 之间。');
    return { ok: false, errors, alphas };
  }

  for (let index = 0; ; index += 1) {
    // 独立计算每一项，避免反复加上步长所累积的舍入误差。
    const value = alphaMin + index * alphaStep;
    if (value - alphaMax > Number.EPSILON) break;
    const alpha = Math.round(value * ALPHA_SCALE) / ALPHA_SCALE;
    if (alpha !== alphas[alphas.length - 1]) alphas.push(alpha);
  }
  return { ok: true, errors, alphas };
}

function findTemperature(points, alpha, hasOutOfRangeAlpha) {
  const result = {
    alpha, valid: false, tempK: null, tempC: null,
    interpolated: false, multiCross: false, crossCount: 0, warnings: []
  };
  let previous = null;
  for (const point of points) {
    let tempK;
    let tempC;
    let interpolated = false;
    if (point.alpha === alpha) {
      // 连续命中同一个 α 的平台算一次，取平台首个实测温度。
      if (!previous || previous.alpha !== alpha) {
        tempK = point.tempK;
        tempC = point.tempC;
      }
    } else if (previous && point.tempK >= previous.tempK &&
        ((previous.alpha < alpha && alpha < point.alpha) ||
         (point.alpha < alpha && alpha < previous.alpha))) {
      const fraction = (alpha - previous.alpha) / (point.alpha - previous.alpha);
      tempK = previous.tempK + fraction * (point.tempK - previous.tempK);
      interpolated = true;
    }
    if (Number.isFinite(tempK) && tempK > 0) {
      result.crossCount += 1;
      if (!result.valid) {
        result.valid = true;
        result.tempK = tempK;
        result.tempC = Number.isFinite(tempC) ? tempC : tempK - CELSIUS_OFFSET;
        result.interpolated = interpolated;
      }
    }
    previous = point;
  }

  if (!result.valid) result.warnings.push(`曲线在升温段未覆盖 α = ${alpha}。`);
  result.multiCross = result.crossCount > 1;
  if (result.multiCross) {
    result.warnings.push(`α = ${alpha} 跨越 ${result.crossCount} 次，使用首次跨越的温度。`);
  }
  if (hasOutOfRangeAlpha) result.warnings.push('曲线中存在超出 [-0.02, 1.02] 的 α。');
  return result;
}

function extractTemperaturesForCurve(convertedCurve, alphaList) {
  const points = convertedCurve && convertedCurve.ok !== false &&
    Array.isArray(convertedCurve.points) ? convertedCurve.points : [];
  const hasOutOfRangeAlpha = points.some(point => point.alpha < -0.02 || point.alpha > 1.02);
  return alphaList.map(alpha => findTemperature(points, alpha, hasOutOfRangeAlpha));
}

export { generateAlphaList, extractTemperaturesForCurve };
