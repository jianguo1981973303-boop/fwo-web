import assert from 'node:assert/strict';
import { processCurveConversion } from '../src/core/conversion.js';
import { generateAlphaList, extractTemperaturesForCurve } from '../src/core/interpolation.js';
import { linearRegression, fitFwoAtAlpha, summarizeFwoResults } from '../src/core/fwo.js';
import { runFwoPipeline } from '../src/core/pipeline.js';
import { getMockExperiment } from '../src/core/mockData.js';

const mock = getMockExperiment();
let passed = 0;
let failed = 0;

function check(name, test) {
  try {
    test();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL  ${name}\n${error.stack}`);
  }
}

function near(actual, expected, tolerance, label) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < tolerance,
    `${label} 的实测值为 ${actual}，期望 ${expected}，绝对误差须小于 ${tolerance}`);
}

function runFromAlphas(heatingRate, temperatures, alphas, tempUnit = 'K') {
  return {
    id: `test-${heatingRate}`, name: `测试炉次 ${heatingRate}`, heatingRate,
    tempUnit, massType: 'mass_mg',
    rawPoints: temperatures.map((temp, index) => ({ temp, mass: 10 - 8 * alphas[index] }))
  };
}

function toKelvin(run) {
  return {
    ...run,
    tempUnit: 'K',
    rawPoints: run.rawPoints.map(({ temp, mass }) => ({ temp: temp + 273.15, mass }))
  };
}

// 一级反应的分离变量解给出 -β ln(1-α) = ∫ A exp(-E/(RT)) dT。
// 用复合 Simpson 积分和二分法求 Tα，独立于 RK4 模拟和线性插值。
function referenceTemperature(alpha, heatingRate) {
  const startK = 373.15;
  const target = -heatingRate * Math.log1p(-alpha);
  const kernel = tempK => 1e10 * Math.exp(-150000 / (8.314 * tempK));
  const intervals = 1024;
  let lower = startK;
  let upper = 973.15;
  for (let iteration = 0; iteration < 44; iteration += 1) {
    const mid = (lower + upper) / 2;
    const step = (mid - startK) / intervals;
    let sum = kernel(startK) + kernel(mid);
    for (let i = 1; i < intervals; i += 1) {
      sum += (i % 2 === 0 ? 2 : 4) * kernel(startK + i * step);
    }
    if (sum * step / 3 < target) lower = mid;
    else upper = mid;
  }
  return (lower + upper) / 2;
}

// 用点对差计算回归斜率，横轴为 1/T，最后将能量从 J/mol 换为 kJ/mol。
function referenceEnergy(heatingRates, temperaturesK) {
  let productSum = 0;
  let squareSum = 0;
  for (let i = 0; i < heatingRates.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      const dx = 1 / temperaturesK[i] - 1 / temperaturesK[j];
      const dy = Math.log10(heatingRates[i] / heatingRates[j]);
      productSum += dx * dy;
      squareSum += dx ** 2;
    }
  }
  return -(productSum / squareSum) * 8.314 / (1000 * 0.4567);
}

console.log('FWO 数学精度验算报告');

check('手算黄金用例', () => {
  // β = 1、10、100 给出 lg β = 0、1、2，1000/T 依次为 2、1.75、1.5。
  const temperatures = [500, 4000 / 7, 2000 / 3];
  const runs = [1, 10, 100].map((rate, i) => {
    const tempK = temperatures[i];
    return runFromAlphas(rate, [tempK - 20, tempK - 10, tempK + 10, tempK + 20, tempK + 30],
      [0, 0.25, 0.75, 0.875, 1]);
  });
  const result = runFwoPipeline(runs, { alphaMin: 0.5, alphaMax: 0.55 });
  assert.equal(result.ok, true);
  const row = result.rows[0];
  const expectedEa = 332560 / 4567;
  row.temperaturesK.forEach(({ tempK, interpolated }, index) => {
    near(tempK, temperatures[index], 1e-10, '黄金用例插值温度');
    assert.equal(interpolated, true);
  });
  near(row.slope, -4, 1e-10, '黄金用例斜率');
  near(row.intercept, 8, 1e-10, '黄金用例截距');
  near(row.eaKjMol, expectedEa, 1e-10, '黄金用例活化能');
  assert.equal(row.r2, 1);
  assert.equal(row.equation, 'lg β = -4.0000 × (1000/T) + 8.0000');
  console.log(`  k = ${row.slope}, C = ${row.intercept}, R² = ${row.r2.toFixed(4)}, ` +
    `Eα = ${row.eaKjMol.toFixed(10)} kJ/mol，绝对误差 ${Math.abs(row.eaKjMol - expectedEa).toExponential(3)} kJ/mol`);
});

check('一级反应模拟全流程与独立积分', () => {
  assert.equal(mock.meta.isSimulated, true);
  for (const run of mock.runs) {
    assert.equal(run.isSimulated, true);
    assert.deepEqual(run.rawPoints[0], { temp: 100, mass: 10 });
    assert.deepEqual(run.rawPoints[run.rawPoints.length - 1], { temp: 700, mass: 2 });
  }
  const result = runFwoPipeline(mock.runs, mock.config);
  assert.equal(result.ok, true, result.errors.join(' '));
  assert.equal(result.method, 'FWO');
  assert.equal(result.isSimulated, true);
  assert.deepEqual(result.heatingRates, [5, 10, 15, 20]);
  assert.equal(result.alphaList.length, 17);
  assert.equal(result.alphaList[0], 0.1);
  assert.equal(result.alphaList[16], 0.9);
  assert.equal(result.summary.includedCount, 17);

  console.log('  模拟条件  E_true = 150.0 kJ/mol，A = 1e10 min⁻¹，β 的单位为 K/min');
  console.log(['α', ...result.heatingRates.map(rate => `Tα(β=${rate}) [K]`),
    '斜率 k', '截距 C', 'R²', 'Eα [kJ/mol]', '拟合方程'].join('\t'));
  let maxTempError = 0;
  let maxEaError = 0;
  for (const row of result.rows) {
    assert.equal(row.status, 'ok');
    const actualTemps = row.temperaturesK.map(point => point.tempK);
    const referenceTemps = result.heatingRates.map(rate => referenceTemperature(row.alpha, rate));
    actualTemps.forEach((tempK, index) => {
      maxTempError = Math.max(maxTempError, Math.abs(tempK - referenceTemps[index]));
    });
    near(row.eaKjMol, referenceEnergy(result.heatingRates, actualTemps), 1e-10, '相同温度的独立拟合');
    const expectedEa = referenceEnergy(result.heatingRates, referenceTemps);
    maxEaError = Math.max(maxEaError, Math.abs(row.eaKjMol - expectedEa));
    console.log([row.alpha.toFixed(2), ...actualTemps.map(tempK => tempK.toFixed(6)),
      row.slope.toFixed(8), row.intercept.toFixed(8), row.r2.toFixed(9),
      row.eaKjMol.toFixed(8), row.equation].join('\t'));
  }
  near(maxTempError, 0, 0.002, '相对独立积分的最大温差');
  near(maxEaError, 0, 0.02, '相对独立积分的最大活化能差');
  const { meanEa, stdEa, minEa, maxEa } = result.summary;
  console.log(`  独立积分对照的最大温差 ${maxTempError.toFixed(8)} K，` +
    `最大活化能差 ${maxEaError.toFixed(8)} kJ/mol`);
  console.log(`  FWO 活化能范围 ${minEa.toFixed(6)}–${maxEa.toFixed(6)} kJ/mol，` +
    `平均 ${meanEa.toFixed(6)} kJ/mol，总体标准差 ${stdEa.toFixed(6)} kJ/mol`);
  console.log(`  FWO 均值相对设定值偏差 ${(meanEa - 150).toFixed(6)} kJ/mol` +
    `（${((meanEa / 150 - 1) * 100).toFixed(4)}%）。该算例的偏差主要来自 Doyle 近似。`);
});

check('℃ 与 K 的提取温度、活化能和 R² 一致', () => {
  const celsius = runFwoPipeline(mock.runs, mock.config);
  const kelvin = runFwoPipeline(mock.runs.map(toKelvin), mock.config);
  assert.equal(celsius.ok, true);
  assert.equal(kelvin.ok, true);
  assert.deepEqual(kelvin.alphaList, celsius.alphaList);
  let maxEaDifference = 0;
  kelvin.rows.forEach((row, index) => {
    const expected = celsius.rows[index];
    near(row.eaKjMol, expected.eaKjMol, 1e-9, '温标一致性 Eα');
    near(row.r2, expected.r2, 1e-12, '温标一致性 R²');
    row.temperaturesK.forEach((point, j) => {
      near(point.tempK, expected.temperaturesK[j].tempK, 1e-10, '温标一致性 Tα');
    });
    maxEaDifference = Math.max(maxEaDifference, Math.abs(row.eaKjMol - expected.eaKjMol));
  });
  console.log(`  两种温标的最大活化能差 ${maxEaDifference.toExponential(3)} kJ/mol`);
});

check('异常升温速率拦截', () => {
  const [first, second, third] = mock.runs;
  for (const [runs, error] of [
    [[first, second], /至少需要 3 组/],
    [[first, second, { ...third, heatingRate: first.heatingRate }], /重复/],
    [[first, second, { ...third, heatingRate: 0 }], /正数/],
    [[first, second, { ...third, heatingRate: NaN }], /有限/]
  ]) {
    const result = runFwoPipeline(runs);
    assert.equal(result.ok, false);
    assert.match(result.errors.join(' '), error);
    assert.deepEqual(result.rows, []);
  }
});

check('三种质量列得到相同转化率和 TG(%)', () => {
  const run = runFromAlphas(5, [300, 400, 500, 600, 700], [0, 0.25, 0.5, 0.75, 1]);
  for (const [massType, masses] of [
    ['mass_mg', [10, 8, 6, 4, 2]],
    ['tg_percent', [100, 80, 60, 40, 20]],
    ['loss_percent', [0, 20, 40, 60, 80]]
  ]) {
    const rawPoints = run.rawPoints.map(({ temp }, index) => ({ temp, mass: masses[index] }));
    const result = processCurveConversion({ ...run, massType, rawPoints });
    assert.equal(result.ok, true);
    assert.deepEqual(result.points.map(point => point.alpha), [0, 0.25, 0.5, 0.75, 1]);
    assert.deepEqual(result.points.map(point => point.tgPercent), [100, 80, 60, 40, 20]);
    assert.deepEqual(result.points.map(point => point.rawMass), masses);
    assert.deepEqual([result.meta.m0, result.meta.mf], [masses[0], masses[4]]);
  }
});

check('温区截取以保留点的首尾为基准，区间边界包含在内', () => {
  const temperatures = [100, 110.1, 120.1, 130.1, 140.1, 150.1, 160];
  const run = runFromAlphas(5, temperatures, [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75], 'C');
  const options = { tempRange: { minC: 110.1, maxC: 150.1 } };
  for (const input of [run, toKelvin(run)]) {
    const result = processCurveConversion(input, options);
    assert.equal(result.ok, true);
    const { m0, mf, rawPointCount, usedPointCount } = result.meta;
    assert.deepEqual([m0, mf, rawPointCount, usedPointCount], [9, 5, 7, 5]);
    near(result.meta.startTempC, 110.1, 1e-10, '温区首点');
    near(result.meta.endTempC, 150.1, 1e-10, '温区末点');
    assert.deepEqual(result.points.map(point => point.alpha), [0, 0.25, 0.5, 0.75, 1]);
  }
  assert.equal(processCurveConversion(run, { tempRange: { minC: 120.1 } }).meta.m0, 8);
  assert.equal(processCurveConversion(run, { tempRange: { maxC: 140.1 } }).meta.mf, 6);
  assert.equal(processCurveConversion(run, { tempRange: { minC: 130.1 } }).ok, false);
  assert.equal(processCurveConversion(run, { tempRange: { minC: 140, maxC: 120 } }).ok, false);

  // 独立以 K 记录的 300.05 在数学上等于 26.9 ℃ 加 273.15。
  const independentKelvin = runFromAlphas(5, [296.15, 297.15, 298.15, 299.15, 300.05, 300.051],
    [0, 0.125, 0.25, 0.375, 0.5, 0.625]);
  const atBoundary = processCurveConversion(independentKelvin, { tempRange: { maxC: 26.9 } });
  assert.equal(atBoundary.ok, true);
  assert.equal(atBoundary.meta.usedPointCount, 5);
  assert.equal(atBoundary.points[4].tempK, 300.05);
});

check('非有限数据、绝对零度和错误质量变化方向被拦截', () => {
  const run = runFromAlphas(5, [100, 200, 300, 400, 500, 600], [0, 0.25, 0.5, 0.75, 0.875, 1], 'C');
  const options = { tempRange: { minC: 200 } };
  for (const badPoint of [{ temp: -273.15, mass: 10 }, { temp: 100, mass: NaN }, { temp: Infinity, mass: 10 }]) {
    const rawPoints = [badPoint, ...run.rawPoints.slice(1)];
    const result = processCurveConversion({ ...run, rawPoints }, options);
    assert.equal(result.ok, false);
    assert.notEqual(result.errors.length, 0);
  }
  const flat = { ...run, rawPoints: run.rawPoints.map(point => ({ ...point, mass: 10 })) };
  assert.equal(processCurveConversion(flat).ok, false);
  assert.equal(processCurveConversion({ ...run, massType: 'loss_percent' }).ok, false);
  const invalidPipeline = runFwoPipeline([flat, ...mock.runs.slice(1)]);
  assert.equal(invalidPipeline.ok, false);
  assert.match(invalidPipeline.errors.join(' '), /m0 必须大于末值 mf/);
});

check('α 网格修约到四位小数并校验参数', () => {
  assert.deepEqual(generateAlphaList(0.1, 0.3, 0.1).alphas, [0.1, 0.2, 0.3]);
  assert.deepEqual(generateAlphaList(0.1, 0.2, 0.033333).alphas, [0.1, 0.1333, 0.1667, 0.2]);
  assert.deepEqual(generateAlphaList(0.1, 0.26, 0.1).alphas, [0.1, 0.2]);
  for (const args of [[0, 0.9, 0.1], [0.9, 0.1, 0.1], [0.1, 1, 0.1], [0.1, 0.9, 0], [0.1, 0.9, 1e-8]]) {
    assert.equal(generateAlphaList(...args).ok, false);
  }
});

check('实测命中与连续平台计一次，未覆盖时不外推', () => {
  const run = runFromAlphas(5, [480, 500, 520, 540, 560], [0, 0.5, 0.5, 0.75, 1]);
  const [hit, absent] = extractTemperaturesForCurve(processCurveConversion(run), [0.5, 1 + Number.EPSILON]);
  assert.deepEqual([hit.valid, hit.tempK, hit.interpolated, hit.crossCount], [true, 500, false, 1]);
  assert.deepEqual([absent.valid, absent.tempK, absent.crossCount], [false, null, 0]);
  assert.match(absent.warnings.join(' '), /未覆盖/);
});

check('局部非单调时保留首次跨越，统计三次跨越并预警', () => {
  const runs = [5, 10, 20].map((rate, index) => runFromAlphas(rate,
    [480, 500, 520, 540, 560, 580].map(temp => temp + index * 20), [0, 0.25, 0.75, 0.25, 0.75, 1]));
  const curve = processCurveConversion(runs[0]);
  assert.match(curve.warnings.join(' '), /非单调/);
  const [crossing] = extractTemperaturesForCurve(curve, [0.5]);
  assert.deepEqual([crossing.tempK, crossing.interpolated, crossing.multiCross, crossing.crossCount],
    [510, true, true, 3]);
  const result = runFwoPipeline(runs, { alphaMin: 0.5, alphaMax: 0.55 });
  assert.equal(result.ok, true);
  assert.equal(result.rows[0].status, 'warning');
  assert.match(result.warnings.join(' '), /跨越 3 次/);
});

check('温度重复、回跳及越界 α 预警', () => {
  const cooling = runFromAlphas(5, [480, 500, 500, 490, 550, 580], [0, -0.125, 0.25, 1.0625, 0.75, 1]);
  const curve = processCurveConversion(cooling);
  assert.equal(curve.ok, true);
  assert.match(curve.warnings.join(' '), /温度重复.*温度回跳.*超出/);
  assert.equal(curve.points[1].alpha, -0.125);
  assert.equal(curve.points[3].alpha, 1.0625);
  const [coolingOnly] = extractTemperaturesForCurve(curve, [0.5]);
  assert.equal(coolingOnly.valid, false);

  const runs = [5, 10, 20].map((rate, index) => runFromAlphas(rate,
    [480, 500, 520, 540, 560].map(temp => temp + index * 20), [0, -0.125, 0.25, 0.75, 1]));
  const [row] = runFwoPipeline(runs, { alphaMin: 0.5, alphaMax: 0.55 }).rows;
  assert.equal(row.status, 'warning');
  assert.ok(row.temperaturesK.every(point => !point.multiCross));
  assert.match(row.warnings.join(' '), /超出 \[-0.02, 1.02\]/);
});

check('最小二乘 R²、低 R² 预警与拟合退化检查', () => {
  const fit = linearRegression([1, 2, 3], [2, 4, 3]);
  assert.deepEqual(fit, { ok: true, slope: 0.5, intercept: 2, r2: 0.25, predictedYs: [2.5, 3, 3.5] });
  assert.equal(linearRegression([1, 1, 1], [2, 4, 3]).ok, false);

  const pairs = [{ heatingRate: 5, tempK: 500 }, { heatingRate: 10, tempK: 650 }, { heatingRate: 20, tempK: 520 }];
  const row = fitFwoAtAlpha(0.5, pairs);
  assert.equal(row.status, 'warning');
  assert.ok(row.r2 < 0.95);
  assert.match(row.warnings.join(' '), /低于预警阈值/);
  assert.equal(fitFwoAtAlpha(0.5, pairs, 0).status, 'ok');
});

check('有效温度不足、非法温度和非正活化能标记 error', () => {
  const pairs = [{ heatingRate: 5, tempK: 650 }, { heatingRate: 10, tempK: 600 }, { heatingRate: 20, tempK: 550 }];
  const negative = fitFwoAtAlpha(0.5, pairs);
  assert.deepEqual([negative.valid, negative.status, negative.included], [false, 'error', false]);
  assert.ok(negative.eaKjMol < 0);
  assert.match(negative.warnings.join(' '), /活化能必须大于 0/);
  const missing = fitFwoAtAlpha(0.5, [...pairs.slice(0, 2), { heatingRate: 20, valid: false, tempK: null }]);
  assert.equal(missing.status, 'error');
  assert.equal(missing.fitPoints.length, 2);
  assert.match(missing.warnings.join(' '), /至少需要 3 组有效温度/);
  const illegal = fitFwoAtAlpha(0.5, [...pairs, { heatingRate: 30, tempK: 0 }]);
  assert.equal(illegal.status, 'error');
  assert.match(illegal.warnings.join(' '), /正开尔文温度/);
  const runs = pairs.map(({ heatingRate, tempK }) => runFromAlphas(heatingRate,
    [tempK - 20, tempK - 10, tempK, tempK + 10, tempK + 20], [0, 0.25, 0.5, 0.75, 1]));
  const failedFit = runFwoPipeline(runs);
  assert.equal(failedFit.ok, false);
  assert.equal(failedFit.summary.errorCount, 17);
});

check('部分 α 缺少升温段覆盖时，保留其余有效拟合', () => {
  const runs = [5, 10, 20].map((rate, index) => runFromAlphas(rate,
    (index === 0 ? [500, 520, 510, 530, 550] : [500, 520, 540, 560, 580])
      .map(temp => temp + 20 * index), [0, 0.25, 0.75, 0.875, 1]));
  const result = runFwoPipeline(runs, { alphaMin: 0.2, alphaMax: 0.8, alphaStep: 0.3 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.rows.map(row => row.valid), [true, false, true]);
  assert.equal(result.rows[1].status, 'error');
  assert.equal(result.summary.errorCount, 1);
  assert.equal(result.summary.includedCount, 2);
});

check('排除和恢复 α 可独立重算均值、总体标准差和计数', () => {
  const rows = Object.freeze([
    { alpha: 0.3, eaKjMol: 100, r2: 0.99, status: 'ok', included: true, valid: true },
    { alpha: 0.4, eaKjMol: 120, r2: 0.94, status: 'warning', included: true, valid: true },
    { alpha: 0.5, eaKjMol: 140, r2: 0.98, status: 'ok', included: true, valid: true },
    { alpha: 0.6, eaKjMol: -20, r2: 1, status: 'error', included: false, valid: false }
  ].map(Object.freeze));

  const excluded = summarizeFwoResults(rows, [0.1 + 0.2]);
  assert.deepEqual(excluded.rows.map(row => row.included), [false, true, true, false]);
  assert.deepEqual(excluded.rows.map(row => row.eaKjMol), [100, 120, 140, -20]);
  assert.deepEqual(excluded.summary, {
    meanEa: 130, stdEa: 10, minEa: 120, maxEa: 140, meanR2: 0.96,
    totalCount: 4, validCount: 3, includedCount: 2, warningCount: 1, errorCount: 1
  });
  const restored = summarizeFwoResults(excluded.rows);
  assert.equal(restored.summary.includedCount, 3);
  assert.equal(restored.summary.meanEa, 120);
  assert.equal(summarizeFwoResults(rows, [0.3, 0.4, 0.5]).summary.meanEa, null);
  assert.equal(rows[0].included, true);
});

check('原始炉次、采样点和配置保持不变', () => {
  const runs = Object.freeze(mock.runs.slice().reverse().map(run => Object.freeze({
    ...run,
    rawPoints: Object.freeze(run.rawPoints.map(point => Object.freeze({ ...point })))
  })));
  const config = Object.freeze({ ...mock.config, excludedAlphas: Object.freeze([0.5]) });
  const snapshot = JSON.stringify({ runs, config });
  const result = runFwoPipeline(runs, config);
  assert.equal(result.ok, true);
  assert.equal(result.summary.includedCount, 16);
  assert.deepEqual(result.heatingRates, [5, 10, 15, 20]);
  assert.deepEqual(runs.map(run => run.heatingRate), [20, 15, 10, 5]);
  assert.equal(JSON.stringify({ runs, config }), snapshot);
});

console.log(`\n验算完成，${passed} 项 PASS，${failed} 项 FAIL。`);
if (failed > 0) process.exitCode = 1;
