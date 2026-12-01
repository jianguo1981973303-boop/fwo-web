const CELSIUS_OFFSET = 273.15;

function processCurveConversion(runInput, options = {}) {
  const {
    id = null, name = null, heatingRate = null, tempUnit = null,
    massType = null, rawPoints
  } = runInput || {};
  const meta = {
    id, name, heatingRate, tempUnit, massType,
    m0: null, mf: null, startTempC: null, endTempC: null,
    rawPointCount: Array.isArray(rawPoints) ? rawPoints.length : 0,
    usedPointCount: 0
  };
  const result = { ok: false, errors: [], warnings: [], meta, points: [] };

  if (tempUnit !== 'C' && tempUnit !== 'K') {
    result.errors.push('温度单位必须为 C 或 K。');
  }
  const isLoss = massType === 'loss_percent';
  if (!isLoss && massType !== 'mass_mg' && massType !== 'tg_percent') {
    result.errors.push('质量类型必须为样品质量、剩余质量百分比或失重率。');
  }
  if (!Array.isArray(rawPoints)) {
    result.errors.push('原始数据必须为温度和质量点数组。');
  }

  const range = options && options.tempRange;
  let minC;
  let maxC;
  if (range != null) {
    if (typeof range !== 'object' || Array.isArray(range)) {
      result.errors.push('温区必须包含摄氏温度下限和／或上限。');
    } else {
      ({ minC, maxC } = range);
      if ((minC !== undefined && !Number.isFinite(minC)) ||
          (maxC !== undefined && !Number.isFinite(maxC))) {
        result.errors.push('温区上下限必须为有限数字。');
      } else if (minC !== undefined && maxC !== undefined && minC > maxC) {
        result.errors.push('温区下限不能高于上限。');
      }
    }
  }
  if (result.errors.length) return result;

  // 在输入温标下比较边界，避免将 K 转回 ℃ 时的舍入误差漏掉端点。
  const isKelvin = tempUnit === 'K';
  const offset = isKelvin ? CELSIUS_OFFSET : 0;
  const minTemp = minC === undefined ? -Infinity : minC + offset;
  const maxTemp = maxC === undefined ? Infinity : maxC + offset;
  // 独立保存的 K 数值与 ℃ 换算后的同一边界可能相差一个浮点舍入单位。
  const minRounding = isKelvin && minTemp > 0 ? Number.EPSILON * Math.max(CELSIUS_OFFSET, minTemp) : 0;
  const maxRounding = isKelvin && maxTemp > 0 ? Number.EPSILON * Math.max(CELSIUS_OFFSET, maxTemp) : 0;
  const selected = [];
  for (let index = 0; index < rawPoints.length; index += 1) {
    const point = rawPoints[index];
    if (!point || !Number.isFinite(point.temp) || !Number.isFinite(point.mass)) {
      result.errors.push(`第 ${index + 1} 个原始点的温度和质量必须为有限数字。`);
      return result;
    }
    const tempK = isKelvin ? point.temp : point.temp + CELSIUS_OFFSET;
    if (tempK <= 0) {
      result.errors.push(`第 ${index + 1} 个原始点的温度必须大于 0 K。`);
      return result;
    }
    if (point.temp >= minTemp - minRounding && point.temp <= maxTemp + maxRounding) {
      selected.push({
        tempC: isKelvin ? point.temp - CELSIUS_OFFSET : point.temp,
        tempK,
        rawMass: point.mass
      });
    }
  }

  meta.usedPointCount = selected.length;
  if (selected.length) {
    const first = selected[0];
    const last = selected[selected.length - 1];
    meta.m0 = first.rawMass;
    meta.mf = last.rawMass;
    meta.startTempC = first.tempC;
    meta.endTempC = last.tempC;
  }
  if (selected.length < 5) {
    result.errors.push(`计算温区至少需要 5 个点，当前保留 ${selected.length} 个点。`);
    return result;
  }

  const { m0, mf } = meta;
  const massChange = isLoss ? mf - m0 : m0 - mf;
  if (!(massChange > 0) || !Number.isFinite(massChange)) {
    result.errors.push(isLoss
      ? '失重率曲线的末值 mf 必须大于初值 m0，且差值必须为有限数字。'
      : '质量曲线的初值 m0 必须大于末值 mf，且差值必须为有限数字。');
    return result;
  }

  let repeatedTemps = 0;
  let fallingTemps = 0;
  let fallingAlphas = 0;
  let outOfRangeAlphas = 0;
  let undefinedTg = false;
  let previous = null;
  for (const point of selected) {
    const { rawMass } = point;
    point.alpha = (isLoss ? rawMass - m0 : m0 - rawMass) / massChange;
    if (!Number.isFinite(point.alpha)) {
      result.errors.push('质量数据超出可计算的数值范围，无法得到有限的转化率。');
      return result;
    }

    let tgPercent = isLoss ? 100 - rawMass : rawMass;
    if (massType === 'mass_mg') tgPercent = (rawMass / m0) * 100;
    point.tgPercent = Number.isFinite(tgPercent) ? tgPercent : null;
    if (point.tgPercent === null) undefinedTg = true;

    if (previous) {
      const temp = isKelvin ? point.tempK : point.tempC;
      const previousTemp = isKelvin ? previous.tempK : previous.tempC;
      if (temp === previousTemp) repeatedTemps += 1;
      if (temp < previousTemp) fallingTemps += 1;
      if (point.alpha < previous.alpha) fallingAlphas += 1;
    }
    if (point.alpha < -0.02 || point.alpha > 1.02) outOfRangeAlphas += 1;
    previous = point;
  }

  if (repeatedTemps) result.warnings.push(`检测到 ${repeatedTemps} 处相邻温度重复。`);
  if (fallingTemps) result.warnings.push(`检测到 ${fallingTemps} 处温度回跳。`);
  if (fallingAlphas) result.warnings.push(`检测到 ${fallingAlphas} 处转化率局部非单调回落。`);
  if (outOfRangeAlphas) result.warnings.push(`有 ${outOfRangeAlphas} 个 α 超出 [-0.02, 1.02]。`);
  if (undefinedTg) result.warnings.push('部分 TG(%) 无法由初始质量归一化。');
  result.points = selected;
  result.ok = true;
  return result;
}

export { processCurveConversion };
