import { linearRegression } from '../core/fwo.js';
import { dataRowIndex } from './fileParser.js';
import { analyzeNumberColumn, looksNumeric, readNumericCell } from './importNumbers.js';
import { analyzeColumnUnits, massLabelUnits, normalizeLabel as normalizeText, temperatureUnit } from './tgaUnits.js';

const COMMON_RATES = [1, 2, 2.5, 3, 4, 5, 7.5, 8, 10, 12.5, 15, 20, 25, 30, 40, 50];

const SAMPLE_TEMP_LABEL = /样品\s*温度|(?<![a-z])sample[\s_-]*temp(?:erature)?(?![a-z])/i;
const PROGRAM_TEMP_LABEL = /程序\s*温度|(?<![a-z])program[\s_-]*temp(?:erature)?(?![a-z])/i;
const TEMP_LABEL = /温度|(?<![a-z])temp(?:erature)?(?![a-z])|^t(?:$|\s*[(\[/]?\s*(?:(?:°\s*)?c(?![a-z])|k(?:elvin)?(?![a-z])|开尔文))/i;
const OTHER_TEMP_LABEL = /炉体|炉膛|炉温|参比|(?<![a-z])(?:furnace|reference)(?![a-z])/i;
const TIME_LABEL = /时间|(?<![a-z])time(?![a-z])/i;
const MASS_DISTRACTOR = /气体|流量|流速|基线|参比|热流|微分|导数|(?<![a-z])(?:flow|purge|gas|baseline|reference|dsc|dta|dtg)(?![a-z])|(?<![a-z])deriv/i;
const BLANK_LABEL = /空白|(?<![a-z])blank(?![a-z])/i;
const CORRECTED_MASS_LABEL = /(?:扣(?:除)?|减(?:去)?|去除)\s*空白|净(?:重|质量)|(?<![a-z])(?:blank[\s_-]*(?:corrected|subtracted)|(?:corrected|net)[\s_-]*(?:mass|weight))(?![a-z])/i;
const RAW_LABEL = /原始\s*(?:样品\s*)?(?:质量|重量)|未\s*(?:减|扣)|(?<![a-z])(?:raw|unsubtracted|uncorrected)(?![a-z])/i;
const MASS_LABEL = /质量|重量|净重|(?<![a-z])(?:mass|weight)(?![a-z])|^m(?:$|\s*[(\[/])/i;
const LOSS_LABEL = /失重率|(?<![a-z])loss(?![a-z])/i;
const TG_SIGNAL = /(?<![a-z])tga?(?![a-z])/i;
const TG_PERCENT_LABEL = /(?:剩余质量|(?<![a-z])tga?)\s*[(\[/]?\s*%/i;
const WT_PERCENT_LABEL = /(?<![a-z])wt\s*[(\[/]?\s*%/i;

const DATE = /(?<!\d)(?:\d{4}([./-])\d{1,2}\1\d{1,2}|[12]\d{3}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日)(?!\d)/g;
const SHORT_DASH_DATE = /(?<!\d)(?<!\d[.,])(?:0?[1-9]|1[0-2])\s*-\s*(?:0?[1-9]|[12]\d|3[01])(?!\d)/g;
const RATIO_OR_PERCENT = /\d+(?:[.,]\d+)?\s*(?::\s*\d+(?:[.,]\d+)?(?:\s*:\s*\d+(?:[.,]\d+)?)*\s*%?|%)/g;
const ABSOLUTE_TEMPERATURE = /(?:终温|设定\s*温度)\s*[:=_-]?\s*[+-]?\s*\d+(?:[.,]\d+)?(?:\s*(?:°\s*c|k(?:elvin)?(?![a-z])|开尔文))?|\d+(?:[.,]\d+)?\s*°\s*c/gi;
const RATE_WITH_UNIT = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:k|°\s*c)\s*(?:[/_]?\s*(?:min(?:ute)?s?(?![a-z\d])|分钟)|[·⋅]?\s*min\s*\^?[-−]\s*1(?!\d))/gi;
const RATE_WITH_LABEL = /(?:升温速率|速率|(?<![a-z])(?:β|beta))\s*(?:[:=_]\s*)?(\d+(?:[.,]\d+)?)(?![\d.,])/gi;
const STANDALONE_K_RATE = /(?<![a-z\d.,])(\d+(?:[.,]\d+)?)\s*k(?![a-z\d])/gi;
const RATE_SUFFIX = /(?:^|[_\s-])(\d+(?:[.,]\d+)?)\s*$/g;

export function isBlankCorrectedMass(value) {
  const header = normalizeText(value);
  return !MASS_DISTRACTOR.test(header) && !RAW_LABEL.test(header) && CORRECTED_MASS_LABEL.test(header);
}

function assessMassColumn(header, rows, startIndex, index, { positional = false, excelPercent = false } = {}) {
  if (MASS_DISTRACTOR.test(header)) return null;
  const uncorrected = RAW_LABEL.test(header);
  const corrected = isBlankCorrectedMass(header);
  // 扣过空白或尚未扣空白的样品质量列都可能包含「空白」。
  if (BLANK_LABEL.test(header) && !uncorrected && !corrected) return null;

  const wtPercent = WT_PERCENT_LABEL.test(header);
  const { unit } = massLabelUnits(header);
  const absoluteUnit = unit === 'g' || unit === 'mg';
  const tgSignal = TG_SIGNAL.test(header);
  const mass = MASS_LABEL.test(header) || corrected || (tgSignal && absoluteUnit);
  const explicitPercent = TG_PERCENT_LABEL.test(header) ||
    (mass && unit === '%') ||
    (excelPercent && !absoluteUnit && (positional || mass || tgSignal || wtPercent));
  const loss = !absoluteUnit && LOSS_LABEL.test(header);
  if (!(positional || mass || explicitPercent || wtPercent || loss)) return null;

  let count = 0;
  let min = Infinity;
  let max = -Infinity;
  let hasAmbiguity = false;
  for (let i = startIndex; i < rows.length; i += 1) {
    const cell = rows[i]?.[index];
    const value = readNumericCell(cell);
    if (value === null && !looksNumeric(cell)) continue;
    count += 1;
    if (value === null) hasAmbiguity = true;
    else {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  if (rows.length && (count < 5 || (!hasAmbiguity && min === max))) return null;

  if (corrected) {
    const type = loss ? 'loss_percent' : explicitPercent ? 'tg_percent' : 'mass_mg';
    return { priority: 0, type };
  }
  if (mass && !uncorrected && !explicitPercent && !wtPercent && !loss) return { priority: 1, type: 'mass_mg' };
  if (loss) return { priority: 2, type: 'loss_percent' };
  if (explicitPercent || (wtPercent && (!rows.length || max > 2))) return { priority: 2, type: 'tg_percent' };
  if (mass && uncorrected) return { priority: 3, type: 'mass_mg' };
  if (positional || (wtPercent && min >= 0 && max <= 1)) {
    return { priority: 4, type: 'mass_mg' };
  }
  return null;
}

function findTemperatureAndTime(labels) {
  const programTempColIndex = labels.findIndex(label => PROGRAM_TEMP_LABEL.test(label));
  const timeColIndex = labels.findIndex(label => TIME_LABEL.test(label));
  let tempColIndex = labels.findIndex(label => SAMPLE_TEMP_LABEL.test(label) && !OTHER_TEMP_LABEL.test(label));
  if (tempColIndex < 0) {
    tempColIndex = labels.findIndex(label => TEMP_LABEL.test(label) &&
      !PROGRAM_TEMP_LABEL.test(label) && !OTHER_TEMP_LABEL.test(label));
  }
  if (tempColIndex < 0) tempColIndex = programTempColIndex;
  return { timeColIndex, tempColIndex, programTempColIndex };
}

export function detectTgaColumns(headers, rows = [], startRow = 1, excelPercentColumns = null) {
  const labels = Array.from(headers ?? [], normalizeText);
  const temperatureColumns = findTemperatureAndTime(labels);
  let tempColIndex = temperatureColumns.tempColIndex;
  const startIndex = dataRowIndex(rows, startRow);
  let massColIndex = -1;
  let mass;
  for (let index = 0; index < labels.length; index += 1) {
    const candidate = assessMassColumn(labels[index], rows, startIndex, index, {
      excelPercent: excelPercentColumns?.has(index) ?? false
    });
    if (candidate && (!mass || candidate.priority < mass.priority)) {
      mass = candidate;
      massColIndex = index;
    }
  }

  const width = rows.reduce((max, row) => Math.max(max, row?.length ?? 0), labels.length);
  if (width === 2) {
    if (tempColIndex < 0) tempColIndex = massColIndex === 0 ? 1 : 0;
    if (massColIndex < 0) {
      const index = tempColIndex === 0 ? 1 : 0;
      mass = assessMassColumn(labels[index] ?? '', rows, startIndex, index, {
        positional: true, excelPercent: excelPercentColumns?.has(index) ?? false
      });
      if (mass) massColIndex = index;
    }
  }

  return {
    tempColIndex,
    massColIndex,
    timeColIndex: temperatureColumns.timeColIndex,
    programTempColIndex: temperatureColumns.programTempColIndex,
    suggestedMassType: mass?.type ?? 'mass_mg',
    suggestedTempUnit: temperatureUnit(labels[tempColIndex]) ?? 'C'
  };
}

export function analyzeTgaColumns(table) {
  const startIndex = dataRowIndex(table.rows, table.suggestedDataStartRow, table.rowNumbers);
  const excelPercentColumns = new Set();
  for (const [rowIndex, cells] of table.excelPercentages ?? []) {
    if (rowIndex < startIndex) continue;
    for (const col of cells.keys()) excelPercentColumns.add(col);
  }
  const columns = detectTgaColumns(table.headers, table.rows, startIndex + 1, excelPercentColumns);
  const temp = analyzeColumnUnits(table, columns.tempColIndex, 'temp');
  const mass = analyzeColumnUnits(table, columns.massColIndex, 'mass');
  return { ...columns, temp, mass, suggestedMassType: mass.conflict ? mass.massType : columns.suggestedMassType };
}

function matchRate(text, pattern, commonOnly = false) {
  for (const [, value] of text.matchAll(pattern)) {
    const rate = readNumericCell(value, 'comma');
    if (rate > 0 && (!commonOnly || COMMON_RATES.includes(rate))) return rate;
  }
  return null;
}

export function guessHeatingRateFromText(text) {
  // 保留分隔位置，避免移除末尾干扰项后把原本位于中间的数字当作后缀。
  const name = normalizeText(text).replace(/\.(?:xlsx|csv|txt)$/i, '')
    .replace(DATE, '#').replace(RATIO_OR_PERCENT, '#');
  const rateWithUnit = matchRate(name, RATE_WITH_UNIT);
  if (rateWithUnit !== null) return rateWithUnit;

  const withoutNoise = name.replace(ABSOLUTE_TEMPERATURE, '#').replace(SHORT_DASH_DATE, '#');
  return matchRate(withoutNoise, RATE_WITH_LABEL) ??
    matchRate(withoutNoise, STANDALONE_K_RATE, true) ??
    matchRate(withoutNoise, RATE_SUFFIX, true);
}

function nearestCommonRate(rate) {
  let nearest = null;
  let smallestDifference = Infinity;
  for (const common of COMMON_RATES) {
    const difference = Math.abs(rate - common);
    if (rate >= common * 0.95 && rate <= common * 1.05 && difference < smallestDifference) {
      nearest = common;
      smallestDifference = difference;
    }
  }
  return nearest;
}

function timeUnitFromHeader(header) {
  const suffix = normalizeText(header).split(TIME_LABEL).at(-1).trim().toLowerCase();
  const parts = suffix.split(/[\s()[\]_/·-]+/).filter(Boolean);
  if (!parts.length) return /^(?:时间|time)$/i.test(normalizeText(header)) ? '' : 'unknown';
  const units = new Set(parts.map(unit => {
    if (/^(h|hrs?|hours?|小时)$/.test(unit)) return 'h';
    if (/^(m|min(?:ute)?s?|分|分钟)$/.test(unit)) return 'min';
    if (/^(s|secs?|seconds?|秒)$/.test(unit)) return 's';
    return 'unknown';
  }));
  return units.size === 1 ? units.values().next().value : 'unknown';
}

function followsSingleRamp(times, temperatures, slope) {
  const window = Math.max(2, Math.floor((times.length - 1) / 20));
  let flatIntervals = 0;
  for (let i = 1; i < times.length; i++) {
    if (times[i] <= times[i - 1] || temperatures[i] < temperatures[i - 1]) return false;
    flatIntervals = temperatures[i] === temperatures[i - 1] ? flatIntervals + 1 : 0;
    if (flatIntervals >= 3) return false;
    if (i < window) continue;
    const local = (temperatures[i] - temperatures[i - window]) / (times[i] - times[i - window]);
    // A high global R² can still hide a change in ramp rate or an isothermal hold.
    if (Math.abs(local - slope) > slope * 0.15) return false;
  }
  return true;
}

export function analyzeHeatingRateFromRows(rows, headers = [], startRow = 1, mappedTempCol = null, options = {}) {
  const { timeColIndex, tempColIndex, programTempColIndex } = findTemperatureAndTime(headers.map(normalizeText));
  const explicitUnit = timeColIndex >= 0 ? timeUnitFromHeader(headers[timeColIndex]) : null;
  const hasKnownUnit = Boolean(explicitUnit && explicitUnit !== 'unknown');
  const none = { rate: null, confidence: 'none', timeUnit: 'unknown', timeColIndex,
    hasKnownUnit, continuous: false, r2: null, verifiedRate: null };
  const regressionTempCol = mappedTempCol ?? (programTempColIndex >= 0 ? programTempColIndex :
    tempColIndex >= 0 ? tempColIndex : options.fallbackTempCol ?? -1);
  if (timeColIndex < 0 || regressionTempCol < 0 || timeColIndex === regressionTempCol) return none;

  const startIndex = dataRowIndex(rows, startRow, options.rowNumbers);
  const timeFormat = analyzeNumberColumn(rows, timeColIndex, startIndex, { declared: options.decimalNotation });
  const tempFormat = analyzeNumberColumn(rows, regressionTempCol, startIndex, {
    declared: options.decimalNotation,
    choice: regressionTempCol === options.fallbackTempCol ? options.numberModes?.temp : null
  });
  if (timeFormat.unresolved || tempFormat.unresolved) return none;
  const times = [];
  const temperatures = [];
  let lastIndex = null;
  let gap = false;
  for (let i = startIndex; i < rows.length; i += 1) {
    const time = readNumericCell(rows[i]?.[timeColIndex], timeFormat.mode);
    const temperature = readNumericCell(rows[i]?.[regressionTempCol], tempFormat.mode);
    if (time === null || temperature === null) continue;
    if (lastIndex !== null && i > lastIndex + 1) gap = true;
    lastIndex = i;
    times.push(time);
    temperatures.push(temperature);
  }
  if (times.length < 10 || times.at(-1) <= times[0]) return none;

  const trim = Math.floor(times.length * 0.15);
  const end = times.length - trim;
  const { ok, slope, r2 } = linearRegression(times.slice(trim, end), temperatures.slice(trim, end));
  if (!ok || slope <= 0 || !(r2 >= 0.85)) return none;

  if (explicitUnit === 'unknown') return none;
  const timeUnit = explicitUnit || (slope < 1 && nearestCommonRate(slope * 60) !== null ? 's' : 'min');
  const inMinutes = value => timeUnit === 'h' ? value / 60 : timeUnit === 's' ? value * 60 : value;
  const rate = inMinutes(slope);
  if (rate < 0.5 || rate > 200) return none;
  const full = linearRegression(times, temperatures);
  const continuous = full.ok && full.slope > 0 && !gap && followsSingleRamp(times, temperatures, full.slope);
  const measured = inMinutes(full.slope);
  const verifiedRate = hasKnownUnit && continuous && full.r2 >= 0.98 && measured >= 0.5 && measured <= 200
    ? Number(measured.toPrecision(12)) : null;
  return {
    rate: nearestCommonRate(rate) ?? Number(rate.toFixed(1)),
    confidence: r2 >= 0.98 ? 'high' : 'low',
    timeUnit, timeColIndex, hasKnownUnit, continuous, r2: full.r2, verifiedRate
  };
}

export function estimateHeatingRateFromRows(rows, headers = [], startRow = 1, mappedTempCol = null) {
  const { rate, confidence, timeUnit } = analyzeHeatingRateFromRows(rows, headers, startRow, mappedTempCol);
  return { rate, confidence, timeUnit };
}

export function resolveSheetHeatingRate({
  sheetName = '', fileName = '', rows = [], headers = [], startRow = 1, mappedTempCol = null, decimalNotation
} = {}) {
  const sheetRate = guessHeatingRateFromText(sheetName);
  if (sheetRate !== null) return { rate: sheetRate, source: 'sheet' };

  const fileRate = guessHeatingRateFromText(fileName);
  if (fileRate !== null) return { rate: fileRate, source: 'file' };

  const { verifiedRate: rate } = analyzeHeatingRateFromRows(rows, headers, startRow, mappedTempCol, { decimalNotation });
  return { rate, source: rate === null ? null : 'estimated' };
}
