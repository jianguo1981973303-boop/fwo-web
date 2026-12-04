const START_TEMP_C = 100;
const END_TEMP_C = 700;
const SAMPLE_STEP = 0.5;
const STEPS_PER_SAMPLE = 10;
const INITIAL_MASS_MG = 10;
const RESIDUAL_MASS_MG = 2;
const ENERGY_J_MOL = 150000;
const PRE_EXPONENTIAL = 1e10;
const GAS_CONSTANT = 8.314;

function simulateRun(heatingRate) {
  const step = SAMPLE_STEP / STEPS_PER_SAMPLE;
  const sampleCount = (END_TEMP_C - START_TEMP_C) / SAMPLE_STEP;
  const rateFactor = -PRE_EXPONENTIAL / heatingRate;
  const energyOverR = ENERGY_J_MOL / GAS_CONSTANT;
  const derivative = (tempK, remaining) => rateFactor * Math.exp(-energyOverR / tempK) * remaining;

  // 对未转化份额 u = 1 - α 应用 RK4，避免 α 接近 1 时的相减损失。
  let remaining = 1;
  const rawPoints = [{ temp: START_TEMP_C, mass: INITIAL_MASS_MG }];
  for (let i = 1; i <= sampleCount; i += 1) {
    const startK = START_TEMP_C + (i - 1) * SAMPLE_STEP + 273.15;
    for (let j = 0; j < STEPS_PER_SAMPLE; j += 1) {
      const tempK = startK + j * step;
      const midK = tempK + step / 2;
      const k1 = derivative(tempK, remaining);
      const k2 = derivative(midK, remaining + step * k1 / 2);
      const k3 = derivative(midK, remaining + step * k2 / 2);
      const k4 = derivative(tempK + step, remaining + step * k3);
      remaining += step * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
    }
    rawPoints.push({
      temp: START_TEMP_C + i * SAMPLE_STEP,
      mass: RESIDUAL_MASS_MG + (INITIAL_MASS_MG - RESIDUAL_MASS_MG) * remaining
    });
  }

  return {
    id: `simulated-${heatingRate}`,
    name: `模拟实验数据 ${heatingRate} K/min`,
    heatingRate,
    tempUnit: 'C',
    massType: 'mass_mg',
    rawPoints,
    isSimulated: true
  };
}

function getMockExperiment() {
  return {
    meta: {
      title: 'FWO 一级反应模拟实验',
      sampleName: '一级反应模拟样品',
      mixRatio: '',
      isSimulated: true,
      note: '一级 Arrhenius 反应模拟数据，设定活化能 150.0 kJ/mol，指前因子 1e10 min⁻¹。'
    },
    runs: [5, 10, 15, 20].map(simulateRun),
    config: {
      alphaMin: 0.1, alphaMax: 0.9, alphaStep: 0.05,
      tempRange: null, r2WarningThreshold: 0.95, excludedAlphas: []
    }
  };
}

export { getMockExperiment };
