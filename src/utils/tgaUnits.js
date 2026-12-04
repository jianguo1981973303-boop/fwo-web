export const normalizeLabel = value => String(value ?? '').normalize('NFKC').trim();

const LOSS = /失重率|质量损失率|减重率|(?<![a-z])(?:mass\s+|weight\s+)?loss(?![a-z])/i;
const REMAINING = /剩余质量|残余质量|剩余重量|残余重量|(?<![a-z])(?:remaining\s+(?:mass|weight)|(?:tg|tga)\s*[(\[/]?\s*%)/i;
const PERCENT = /%|百分比|(?<![a-z])percent(?:age)?(?![a-z])/i;
const TEMP_C = /摄氏(?:度)?|(?<![a-z])(?:°\s*c|deg\s*c|celsius|c)(?![a-z0-9])(?!\s*[/·]\s*\w)/i;
const TEMP_K = /开尔文|(?<![a-z])k(?:elvin)?(?![a-z0-9])(?!\s*(?:[/·]\s*\w|_?\s*(?:min\b|分钟)))/i;
const GROUPED_MASS_UNIT = /(?<![a-zµμ])(?:kg|mg|[uµμ]g|g)\s*[/·]/i;
const MASS_UNIT_TOKEN = /(?<![a-zµμ])(?:mg|g)(?![a-z0-9])(?!(?:\s*(?:\/|\^|[·*]|min\b|s\b|秒|分钟)))/i;
const UNIT_TEXT = /^(?:(?:°\s*)?c|k(?:elvin)?|celsius|deg\s*c|摄氏(?:度)?|开尔文|(?:k|m|u|μ|µ)?g|毫克|微克|克|%|百分比|s(?:ec(?:ond)?s?)?|min(?:ute)?s?|h(?:r|our)?s?|秒|分钟|分|小时|m?w|mv|m?l|pa|kpa|au|a\.u\.|m?l\s*\/\s*min|(?:k|°\s*c|mg|g|%)\s*\/\s*(?:min|s))$/i;
const UNIT_SUFFIX = /(?:[\s_/]+)?(?:°\s*c|kelvin|celsius|开尔文|摄氏(?:度)?|(?<![a-zµμ])(?:c|k|mg|g|毫克|克)|%)$/i;

export function isUnitCell(value) {
  const text = normalizeLabel(value).replace(/^[([{]\s*|\s*[)\]}]$/g, '');
  return UNIT_TEXT.test(text) || ((LOSS.test(text) || REMAINING.test(text)) && PERCENT.test(text));
}

export function temperatureUnit(value) {
  const text = normalizeLabel(value);
  if (TEMP_K.test(text)) return 'K';
  if (TEMP_C.test(text)) return 'C';
  return null;
}

export function massLabelUnits(value) {
  const text = normalizeLabel(value);
  let unit = null;
  if (PERCENT.test(text)) unit = '%';
  else if (/毫克/.test(text) && !/毫克\s*[/·]/.test(text)) unit = 'mg';
  else if (/(?:^|[^千微毫])克(?!\s*[/·])/.test(text)) unit = 'g';
  else if (!GROUPED_MASS_UNIT.test(text)) unit = text.match(MASS_UNIT_TOKEN)?.[0].toLowerCase() ?? null;

  // 同是百分数时，列名与单位行仍可能指向两种不同质量信号。
  let signal = null;
  if (unit === '%' || unit === null) {
    if (LOSS.test(text)) signal = 'loss_percent';
    else if (REMAINING.test(text)) signal = 'tg_percent';
  }
  return { unit: unit ?? (signal ? '%' : null), signal };
}

export function analyzeColumnUnits(table, index, kind) {
  const headerCell = table.headerRowCells?.[index] ?? table.headers?.[index] ?? '';
  const unitCell = table.unitRowCells?.[index] ?? '';
  const analyze = kind === 'temp' ? value => ({ unit: temperatureUnit(value), signal: null }) : massLabelUnits;
  const header = analyze(headerCell);
  const second = analyze(unitCell);
  const conflict = Boolean(
    (header.unit && second.unit && header.unit !== second.unit) ||
    (header.signal && second.signal && header.signal !== second.signal)
  );
  const unit = header.unit ?? second.unit;
  const signal = header.signal ?? second.signal;
  const fromUnitRow = !header.unit && second.unit ||
    (!conflict && kind === 'mass' && !header.signal && second.signal);
  return {
    unit,
    massType: unit === '%' ? signal ?? 'tg_percent' : 'mass_mg',
    source: fromUnitRow ? 'unitRow' : header.unit ? 'header' : 'default',
    conflict,
    headerCell,
    unitCell
  };
}

export function normalizedColumnName(table, index) {
  const header = normalizeLabel(table.headerRowCells?.[index] ??
    (table.suggestedHeaderRow ? table.headers?.[index] : '')).toLowerCase();
  if (!header || /^第\s*\d+\s*列$/.test(header)) return '';
  const name = header.replace(/\s*[(\[]([^[\]()]+)[)\]]\s*$/, (match, content) => isUnitCell(content) ? '' : match);
  return name.replace(UNIT_SUFFIX, '').replace(/[\s_]+/g, ' ').trim() || header;
}
