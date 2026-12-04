import { linearRegression } from '../core/fwo.js';

const COMMON_RATES = [1, 2, 2.5, 3, 4, 5, 7.5, 8, 10, 12.5, 15, 20, 25, 30, 40, 50];
const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*|,\d+)?|[.,]\d+)(?:e[+-]?\d+)?$/i;

const SAMPLE_TEMP_LABEL = /样品\s*温度|(?<![a-z])sample[\s_-]*temp(?:erature)?(?![a-z])/i;
const PROGRAM_TEMP_LABEL = /程序\s*温度|(?<![a-z])program[\s_-]*temp(?:erature)?(?![a-z])/i;
const TEMP_LABEL = /温度|(?<![a-z])temp(?:erature)?(?![a-z])|^t(?:$|\s*[(\[/]?\s*(?:(?:°\s*)?c(?![a-z])|k(?:elvin)?(?![a-z])|开尔文))/i;
const OTHER_TEMP_LABEL = /炉体|炉膛|炉温|参比|(?<![a-z])(?:furnace|reference)(?![a-z])/i;
const KELVIN_UNIT = /(?:开尔文|(?<![a-z])k(?:elvin)?(?![a-z]))(?!\s*[/_·⋅]?\s*(?:min(?:ute)?s?(?![a-z])|分钟))/i;
const TIME_LABEL = /时间|(?<![a-z])time(?![a-z])/i;
const MASS_DISTRACTOR = /气体|流量|流速|基线|参比|热流|微分|导数|(?<![a-z])(?:flow|purge|gas|baseline|reference|dsc|dta|dtg)(?![a-z])|(?<![a-z])deriv/i;
const BLANK_LABEL = /空白|(?<![a-z])blank(?![a-z])/i;
const CORRECTED_MASS_LABEL = /(?:扣|减)空白.*(?:质量|重量)/;
const UNSUBTRACTED_MASS_LABEL = /未减.*(?:质量|重量|(?<![a-z])(?:mass|weight)(?![a-z]))/i;
const RAW_LABEL = /未减|(?<![a-z])(?:raw|unsubtracted)(?![a-z])/i;
const MASS_LABEL = /质量|重量|净重|(?<![a-z])(?:mass|weight)(?![a-z])/i;
const LOSS_LABEL = /失重率|(?<![a-z])loss(?![a-z])/i;
const TG_PERCENT_LABEL = /(?:剩余质量|(?<![a-z])tg)\s*[(\[/]?\s*%/i;
const WT_PERCENT_LABEL = /(?<![a-z])wt\s*[(\[/]?\s*%/i;

const DATE = /(?<!\d)(?:\d{4}([./-])\d{1,2}\1\d{1,2}|[12]\d{3}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日)(?!\d)/g;
const SHORT_DASH_DATE = /(?<!\d)(?<!\d[.,])(?:0?[1-9]|1[0-2])\s*-\s*(?:0?[1-9]|[12]\d|3[01])(?!\d)/g;
const RATIO_OR_PERCENT = /\d+(?:[.,]\d+)?\s*(?::\s*\d+(?:[.,]\d+)?(?:\s*:\s*\d+(?:[.,]\d+)?)*\s*%?|%)/g;
const ABSOLUTE_TEMPERATURE = /(?:终温|设定\s*温度)\s*[:=_-]?\s*[+-]?\s*\d+(?:[.,]\d+)?(?:\s*(?:°\s*c|k(?:elvin)?(?![a-z])|开尔文))?|\d+(?:[.,]\d+)?\s*°\s*c/gi;
const RATE_WITH_UNIT = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:k|°\s*c)\s*(?:[/_]?\s*(?:min(?:ute)?s?(?![a-z\d])|分钟)|[·⋅]?\s*min\s*\^?[-−]\s*1(?!\d))/gi;
const RATE_WITH_LABEL = /(?:升温速率|速率|(?<![a-z])(?:β|beta))\s*(?:[:=_]\s*)?(\d+(?:[.,]\d+)?)(?![\d.,])/gi;
const STANDALONE_K_RATE = /(?<![a-z\d.,])(\d+(?:[.,]\d+)?)\s*k(?![a-z\d])/gi;
const RATE_SUFFIX = /(?:^|[_\s-])(\d+(?:[.,]\d+)?)\s*$/g;

function normalizeText(value) {
  return String(value ?? '').normalize('NFKC').trim();
}

function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!DECIMAL_NUMBER.test(text)) return null;
  const number = Number(text.replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

function dataStartIndex(startRow) {
  const rowNumber = Number(startRow);
  return Number.isInteger(rowNumber) && rowNumber > 0 ? rowNumber - 1 : 0;
}

function assessMassColumn(header, rows, startIndex, index, positional = false) {
  if (MASS_DISTRACTOR.test(header)) return null;
  const uncorrected = UNSUBTRACTED_MASS_LABEL.test(header);
  // 扣过空白或尚未扣空白的样品质量列都可能包含「空白」。
  if (BLANK_LABEL.test(header) && !uncorrected && !CORRECTED_MASS_LABEL.test(header)) return null;

  const wtPercent = WT_PERCENT_LABEL.test(header);
  const explicitPercent = TG_PERCENT_LABEL.test(header) ||
    (MASS_LABEL.test(header) && /%|百分比|percent/i.test(header));
  const percent = wtPercent || explicitPercent;
  const loss = LOSS_LABEL.test(header);
  const mass = MASS_LABEL.test(header) && !RAW_LABEL.test(header);
  if (!(positional || mass || uncorrected || percent || loss)) return null;

  let count = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let i = startIndex; i < rows.length; i += 1) {
    const value = toFiniteNumber(rows[i]?.[index]);
    if (value === null) continue;
    count += 1;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (rows.length && (count < 5 || min === max)) return null;

  if (mass && !percent && !loss) return { priority: 1, type: 'mass_mg' };
  if (loss) return { priority: 2, type: 'loss_percent' };
  if (explicitPercent || (wtPercent && (!rows.length || max > 2))) return { priority: 2, type: 'tg_percent' };
  if (uncorrected) return { priority: 3, type: 'mass_mg' };
  if (positional || (wtPercent && min >= 0 && max <= 1)) {
    return { priority: 4, type: 'mass_mg' };
  }
  return null;
}

export function detectTgaColumns(headers, rows = [], startRow = 1) {
  const labels = Array.from(headers ?? [], normalizeText);
  const programTempColIndex = labels.findIndex(label => PROGRAM_TEMP_LABEL.test(label));
  const timeColIndex = labels.findIndex(label => TIME_LABEL.test(label));
  let tempColIndex = labels.findIndex(label => SAMPLE_TEMP_LABEL.test(label) && !OTHER_TEMP_LABEL.test(label));
  if (tempColIndex < 0) {
    tempColIndex = labels.findIndex(label => TEMP_LABEL.test(label) &&
      !PROGRAM_TEMP_LABEL.test(label) && !OTHER_TEMP_LABEL.test(label));
  }
  if (tempColIndex < 0) tempColIndex = programTempColIndex;

  const startIndex = dataStartIndex(startRow);
  let massColIndex = -1;
  let mass;
  for (let index = 0; index < labels.length; index += 1) {
    const candidate = assessMassColumn(labels[index], rows, startIndex, index);
    if (candidate && (!mass || candidate.priority < mass.priority)) {
      mass = candidate;
      massColIndex = index;
      if (mass.priority === 1) break;
    }
  }

  const width = rows.reduce((max, row) => Math.max(max, row?.length ?? 0), labels.length);
  if (width === 2) {
    if (tempColIndex < 0) tempColIndex = massColIndex === 0 ? 1 : 0;
    if (massColIndex < 0) {
      const index = tempColIndex === 0 ? 1 : 0;
      mass = assessMassColumn(labels[index] ?? '', rows, startIndex, index, true);
      if (mass) massColIndex = index;
    }
  }

  return {
    tempColIndex,
    massColIndex,
    timeColIndex,
    programTempColIndex,
    suggestedMassType: mass?.type ?? 'mass_mg',
    suggestedTempUnit: KELVIN_UNIT.test(labels[tempColIndex] ?? '') ? 'K' : 'C'
  };
}

function matchRate(text, pattern, commonOnly = false) {
  for (const [, value] of text.matchAll(pattern)) {
    const rate = toFiniteNumber(value);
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
  const unit = suffix.replace(/^[\s(_\[/·-]+|[\s)\]]+$/g, '');
  if (!unit) return /^(?:时间|time)$/i.test(normalizeText(header)) ? '' : 'unknown';
  if (/^(h|hrs?|hours?|小时)$/.test(unit)) return 'h';
  if (/^(m|min(?:ute)?s?|分|分钟)$/.test(unit)) return 'min';
  if (/^(s|secs?|seconds?|秒)$/.test(unit)) return 's';
  return 'unknown';
}

export function estimateHeatingRateFromRows(rows, headers = [], startRow = 1, mappedTempCol = null) {
  const none = { rate: null, confidence: 'none', timeUnit: 'unknown' };
  const { timeColIndex, tempColIndex, programTempColIndex } = detectTgaColumns(headers, rows, startRow);
  const regressionTempCol = mappedTempCol ?? (programTempColIndex >= 0 ? programTempColIndex : tempColIndex);
  if (timeColIndex < 0 || regressionTempCol < 0 || timeColIndex === regressionTempCol) return none;

  const times = [];
  const temperatures = [];
  for (let i = dataStartIndex(startRow); i < rows.length; i += 1) {
    const time = toFiniteNumber(rows[i]?.[timeColIndex]);
    const temperature = toFiniteNumber(rows[i]?.[regressionTempCol]);
    if (time === null || temperature === null) continue;
    times.push(time);
    temperatures.push(temperature);
  }
  if (times.length < 10 || times.at(-1) <= times[0]) return none;

  const trim = Math.floor(times.length * 0.15);
  const end = times.length - trim;
  const { ok, slope, r2 } = linearRegression(times.slice(trim, end), temperatures.slice(trim, end));
  if (!ok || slope <= 0 || !(r2 >= 0.85)) return none;

  const explicitUnit = timeUnitFromHeader(headers[timeColIndex]);
  if (explicitUnit === 'unknown') return none;
  const timeUnit = explicitUnit || (slope < 1 && nearestCommonRate(slope * 60) !== null ? 's' : 'min');
  const rate = timeUnit === 'h' ? slope / 60 : timeUnit === 's' ? slope * 60 : slope;
  if (rate < 0.5 || rate > 200) return none;
  return {
    rate: nearestCommonRate(rate) ?? Number(rate.toFixed(1)),
    confidence: r2 >= 0.98 ? 'high' : 'low',
    timeUnit
  };
}

export function resolveSheetHeatingRate({ sheetName = '', fileName = '', rows = [], headers = [], startRow = 1, mappedTempCol = null } = {}) {
  const sheetRate = guessHeatingRateFromText(sheetName);
  if (sheetRate !== null) return { rate: sheetRate, source: 'sheet' };

  const fileRate = guessHeatingRateFromText(fileName);
  if (fileRate !== null) return { rate: fileRate, source: 'file' };

  const { rate } = estimateHeatingRateFromRows(rows, headers, startRow, mappedTempCol);
  return { rate, source: rate === null ? null : 'estimated' };
}
