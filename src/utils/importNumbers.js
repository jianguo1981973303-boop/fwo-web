const PLAIN_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const COMMA_NUMBER = /^[+-]?(?:\d+)?,\d+(?:e[+-]?\d+)?$/i;
const GROUPED_NUMBER = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?(?:e[+-]?\d+)?$/i;
const AMBIGUOUS_NUMBER = /^[+-]?[1-9]\d{0,2},\d{3}(?:e[+-]?\d+)?$/i;

function numericStyle(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? 'plain' : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (PLAIN_NUMBER.test(text)) return text.includes('.') ? 'point' : 'plain';
  if (AMBIGUOUS_NUMBER.test(text)) return 'ambiguous';
  if (COMMA_NUMBER.test(text)) return 'comma';
  return GROUPED_NUMBER.test(text) ? 'grouped' : null;
}

export function looksNumeric(value) {
  return numericStyle(value) !== null;
}

export function readNumericCell(value, choice = null) {
  let style = numericStyle(value);
  if (style === 'ambiguous') style = choice;
  if (!style) return null;
  if (typeof value === 'number') return value;
  const text = value.trim();
  const number = Number(style === 'comma' ? text.replace(',', '.') :
    style === 'grouped' ? text.replaceAll(',', '') : text);
  return Number.isFinite(number) ? number : null;
}

export function analyzeNumberColumn(rows, col, startIndex, { declared, choice, rowNumbers } = {}) {
  const styles = new Set();
  const examples = [];
  let count = 0;
  for (let i = startIndex; i < rows.length; i++) {
    const value = rows[i]?.[col];
    const style = numericStyle(value);
    if (!style) continue;
    if (style !== 'ambiguous') {
      styles.add(style);
      continue;
    }
    count++;
    if (examples.length < 3) {
      examples.push({
        row: rowNumbers?.[i] ?? i + 1,
        raw: value,
        asDecimal: readNumericCell(value, 'comma'),
        asThousands: readNumericCell(value, 'grouped')
      });
    }
  }
  const compatibleComma = !styles.has('point') && !styles.has('grouped');
  let mode = ['comma', 'grouped'].includes(choice) ? choice : null;
  if (!mode && declared === 'comma' && compatibleComma) mode = 'comma';
  if (!mode && declared === 'point' && !styles.has('comma')) mode = 'grouped';
  if (!mode && !declared && compatibleComma && styles.has('comma')) mode = 'comma';
  return { mode, unresolved: count > 0 && !mode, count, examples };
}
