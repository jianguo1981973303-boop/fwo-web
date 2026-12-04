import { analyzeNumberColumn, looksNumeric, readNumericCell } from './importNumbers.js';
import { isUnitCell } from './tgaUnits.js';

const PREVIEW_ROWS = 50;
const DATA_RUN_LENGTH = 3;
const DELIMITERS = [',', '\t', ';', '  ', ' '];
const METADATA_LABEL = /^(?:#|(?:sample(?:\s+(?:name|id))?|instrument(?:\s+(?:name|model))?|operator|material|method|date|file(?:\s+name)?|comment|decimal|heating\s*rate|样品(?:名(?:称)?|编号)?|仪器(?:名称|型号)?|操作人(?:员)?|实验日期|实验名称|文件名|升温速率|备注)\s*(?:$|[:：=]))/i;
const TEMPERATURE_LABEL = /温度|(?:^|[^a-z])temp(?:erature)?(?=$|[^a-z])|^t(?:$|\s*[(\[/°℃])/i;
const MASS_LABEL = /质量|重量|失重|净重|(?:^|[^a-z])(?:mass|weight|tga?)(?=$|[^a-z])|^m(?:$|\s*[(\[/])/i;
const COMMON_HEATING_RATES = new Set([1, 2, 2.5, 3, 4, 5, 7.5, 8, 10, 12.5, 15, 20, 25, 30, 40, 50]);

function countNumbers(row) {
  return row.filter(looksNumeric).length;
}

export function hasNumericRows(rows, startIndex = 0, minimum = 5) {
  let found = 0;
  for (let i = startIndex; i < rows.length; i++) {
    if (!isMetadata(rows[i]) && countNumbers(rows[i]) >= 2 && ++found >= minimum) return true;
  }
  return false;
}

function isMetadata(row) {
  const firstCell = row.find(cell => String(cell ?? '').trim() !== '');
  return firstCell !== undefined && METADATA_LABEL.test(String(firstCell).trim());
}

function readRows(text, delimiter, limit = Infinity, rowNumbers = null) {
  const rows = [];
  const spaceDelimited = delimiter[0] === ' ';
  let row = [];
  let field = '';
  let quotedField = false;
  let inQuotes = false;
  let lineNumber = 1;
  let rowNumber = 1;

  function endField() {
    row.push(quotedField ? field : field.trim());
    field = '';
    quotedField = false;
  }

  function endRow() {
    if (!spaceDelimited || row.length === 0 || quotedField || field.trim()) endField();
    rows.push(row);
    rowNumbers?.push(rowNumber);
    row = [];
  }

  for (let i = 0; i < text.length && rows.length < limit; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char !== '"') {
        field += char;
        if (char === '\r' || char === '\n') {
          if (char === '\r' && text[i + 1] === '\n') field += text[++i];
          lineNumber++;
        }
      } else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        inQuotes = false;
      }
    } else if (text.startsWith(delimiter, i)) {
      if (!spaceDelimited || row.length || quotedField || field.trim()) endField();
      if (spaceDelimited) {
        while (text[i + 1] === ' ') i++;
      }
    } else if (char === '\r' || char === '\n') {
      endRow();
      if (char === '\r' && text[i + 1] === '\n') i++;
      rowNumber = ++lineNumber;
    } else if (char === '"' && !quotedField && !field.trim()) {
      field = '';
      quotedField = true;
      inQuotes = true;
    } else if (!quotedField || (char !== ' ' && char !== '\t')) {
      field += char;
    }
  }

  if (rows.length < limit && (row.length || field || quotedField)) endRow();
  return rows;
}

function findDataRun(rows, end = rows.length) {
  let length = 0;
  let width = 0;
  for (let i = 0; i < end; i++) {
    const row = rows[i];
    const numeric = countNumbers(row);
    const first = row.find(cell => String(cell ?? '').trim() !== '');
    if (isMetadata(row) || numeric < 2 || (!looksNumeric(first) && numeric * 3 < row.length * 2)) {
      length = 0;
      continue;
    }
    length = row.length === width ? length + 1 : 1;
    width = row.length;
    if (length >= DATA_RUN_LENGTH) return i - DATA_RUN_LENGTH + 1;
  }
  return -1;
}

function scoreDelimiters(text) {
  let best = { delimiter: ',', dataScore: -1, widthCount: 0, hasRun: false };
  for (const delimiter of DELIMITERS) {
    const rows = readRows(text, delimiter, PREVIEW_ROWS);
    const hasRun = findDataRun(rows) >= 0;
    const widths = new Map();
    let dataScore = 0;
    let widthCount = 0;
    for (const row of rows) {
      if (row.length < 2) continue;
      const numbers = isMetadata(row) ? 0 : countNumbers(row);
      if (numbers >= 2) dataScore += numbers / row.length;
      const count = (widths.get(row.length) || 0) + 1;
      widths.set(row.length, count);
      widthCount = Math.max(widthCount, count);
    }
    if ((hasRun && !best.hasRun) || (hasRun === best.hasRun &&
      (dataScore > best.dataScore || (dataScore === best.dataScore && widthCount > best.widthCount)))) {
      best = { delimiter, dataScore, widthCount, hasRun };
    }
  }
  return best;
}

function guessDelimiter(text) {
  const initial = scoreDelimiters(text);
  if (initial.hasRun) return initial.delimiter;

  // Inspect only small windows containing plausible records. Split the entire file
  // exactly once, after finding the separator.
  let windowStart = 0;
  let consecutive = 0;
  for (const match of text.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)) {
    const line = match[0].trim();
    if (!line || METADATA_LABEL.test(line) || !/\d.*\d/.test(line)) {
      consecutive = 0;
      continue;
    }
    if (consecutive++ === 0) windowStart = match.index;
    if (consecutive < DATA_RUN_LENGTH) continue;
    const candidate = scoreDelimiters(text.slice(windowStart, match.index + match[0].length));
    if (candidate.hasRun) return candidate.delimiter;
    consecutive = 0;
  }
  return initial.delimiter;
}

function suggestLayout(rows, limit = PREVIEW_ROWS, scanBeyond = false) {
  const cellText = cell => String(cell ?? '').trim();
  const isNamedHeader = row => {
    const temperatureCol = row.findIndex(cell => TEMPERATURE_LABEL.test(cellText(cell)));
    return temperatureCol >= 0 && countNumbers(row) === 0 && !isMetadata(row) &&
      row.some((cell, index) => index !== temperatureCol && MASS_LABEL.test(cell));
  };
  let offset = 0;
  let end = limit;
  let lateData = -1;
  if (scanBeyond && rows.length > limit && findDataRun(rows, limit) < 0) {
    lateData = findDataRun(rows);
    if (lateData >= 0) {
      offset = Math.max(0, lateData - limit);
      for (let i = lateData - 1; i >= 0; i--) {
        if (isNamedHeader(rows[i])) {
          offset = i;
          break;
        }
      }
      end = lateData + limit;
    }
  }
  const preview = rows.slice(offset, end);
  const numbers = preview.map(row => isMetadata(row) ? 0 : countNumbers(row));
  const isUnitRow = row => {
    const cells = row.filter(cellText);
    return cells.length > 0 && cells.every(isUnitCell);
  };
  const isHeader = (row, index) => numbers[index] === 0 && !isMetadata(row) &&
    row.filter(cellText).length >= 2 && !isUnitRow(row);
  let headerIndex = preview.findIndex((row, index) =>
    (lateData < 0 || index + offset < lateData) && isNamedHeader(row));
  const dataIndex = lateData >= 0 ? lateData - offset :
    numbers.findIndex((count, index) => index > headerIndex && count >= 2);

  if (headerIndex === -1) {
    if (dataIndex === -1) {
      headerIndex = preview.findIndex(isHeader);
    } else {
      const width = preview[dataIndex].length;
      for (let i = dataIndex - 1; i >= 0; i--) {
        if (preview[i].length === width && isHeader(preview[i], i)) {
          headerIndex = i;
          break;
        }
      }
    }
  }

  const header = preview[headerIndex] || [];
  const following = preview[headerIndex + 1];
  const unitIndex = headerIndex >= 0 && following && following.length <= header.length &&
    (dataIndex === -1 || headerIndex + 1 < dataIndex) && isUnitRow(following) ? headerIndex + 1 : -1;
  const units = preview[unitIndex] || [];
  const dataRows = preview.slice(Math.max(dataIndex, 0));
  const width = dataRows.reduce((max, row, index) => {
    return dataIndex === -1 || numbers[dataIndex + index] >= 2 ? Math.max(max, row.length) : max;
  }, header.length);

  return {
    suggestedHeaderRow: headerIndex < 0 ? 0 : offset + headerIndex + 1,
    suggestedUnitRow: unitIndex < 0 ? 0 : offset + unitIndex + 1,
    suggestedDataStartRow: offset + (dataIndex === -1 ? Math.max(headerIndex, unitIndex) + 2 : dataIndex + 1),
    headerRowCells: header.slice(),
    unitRowCells: units.slice(),
    headers: Array.from({ length: width }, (_, index) => {
      const label = cellText(header[index]) || `第${index + 1}列`;
      const unit = cellText(units[index]);
      return unit ? `${label} [${unit.replace(/^[([{]\s*|\s*[)\]}]$/g, '')}]` : label;
    })
  };
}

/**
 * 自动识别 UTF-8 / UTF-16 / GB18030(GBK) 字节流，兼容国内热重仪器导出的 GBK CSV/TXT。
 */
function readUtf16(bytes, littleEndian, hasBom) {
  const encoding = littleEndian ? 'UTF-16LE' : 'UTF-16BE';
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    return { text, encoding, encodingNotice: `检测到 ${encoding} 编码${hasBom ? '' : '（无 BOM）'}，已自动解码。` };
  } catch {
    throw new Error(`${encoding} 文件包含截断或损坏的字符，请从仪器重新导出。`);
  }
}

function detectUtf16(bytes) {
  // 数字、换行和分隔符的 ASCII 字节在 UTF-16 中与零字节成对。
  let le = 0;
  let be = 0;
  const pairs = Math.floor(Math.min(bytes.length, 8192) / 2);
  for (let i = 0; i < pairs; i++) {
    const first = bytes[2 * i];
    const second = bytes[2 * i + 1];
    if (second === 0 && first > 0 && first < 128) le++;
    if (first === 0 && second > 0 && second < 128) be++;
  }
  if (Math.max(le, be) < 4 || Math.max(le, be) < pairs * 0.15 ||
      Math.min(le, be) > Math.max(le, be) / 4) return null;
  const decoded = readUtf16(bytes, le > be, false);
  if (/[\u0000-\u0008\u000e-\u001f]/.test(decoded.text)) return null;
  // 仪器说明行可占据表头；直接查找数值记录，不受预览行数限制。
  const numericLine = /^\s*[+-]?[\d.,]+(?:e[+-]?\d+)?[\t ,;]+[+-]?[\d.,]+/im;
  return numericLine.test(decoded.text) ? decoded : null;
}

function decodeTextBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
  if (bytes.length === 0) {
    return { text: '', encoding: 'UTF-8', encodingNotice: null };
  }

  // 检查 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(bytes.subarray(3)),
      encoding: 'UTF-8',
      encodingNotice: null
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return readUtf16(bytes.subarray(2), true, true);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return readUtf16(bytes.subarray(2), false, true);
  }

  const utf16 = detectUtf16(bytes);
  if (utf16) return utf16;

  // 先严格按 UTF-8 解码
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, encoding: 'UTF-8', encodingNotice: null };
  } catch (error) {
    // 非 UTF-8 时自动回退到 GB18030（兼容 GBK / GB2312）
    try {
      const text = new TextDecoder('gb18030', { fatal: false }).decode(bytes);
      return {
        text,
        encoding: 'GB18030',
        encodingNotice: '检测到非 UTF-8 文件，已自动按 GB18030 (GBK) 编码读取。'
      };
    } catch (fallbackError) {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      return { text, encoding: 'UTF-8', encodingNotice: null };
    }
  }
}

function readDecimalNotation(rows, startIndex) {
  const declarations = new Set();
  for (let i = 0; i < startIndex; i++) {
    const match = rows[i]?.join(' ').match(/^\s*#?\s*decimal\s*[:：=]\s*(comma|point|dot)\s*$/i);
    if (match) declarations.add(match[1].toLowerCase() === 'comma' ? 'comma' : 'point');
  }
  return declarations.size > 1 ? 'conflict' : declarations.values().next().value ?? null;
}

export function dataRowIndex(rows, startRow, rowNumbers) {
  const rowNumber = Number(startRow);
  if (!Number.isInteger(rowNumber) || rowNumber <= 1) return 0;
  if (!rowNumbers) return rowNumber - 1;
  const index = rowNumbers.findIndex(number => number >= rowNumber);
  return index === -1 ? rows.length : index;
}

function parseTextTable(text, fileName = '', extra = {}) {
  const fromExcel = Array.isArray(text);
  const content = fromExcel ? '' : String(text == null ? '' : text).replace(/^\uFEFF/, '');
  const rowNumbers = fromExcel ? null : [];
  const rows = fromExcel ? text : readRows(content, guessDelimiter(content), Infinity, rowNumbers);
  const layout = suggestLayout(rows, extra.layoutPreviewRows, !fromExcel);
  const decimalNotation = readDecimalNotation(rows, layout.suggestedDataStartRow - 1);
  if (rowNumbers) {
    for (const field of ['suggestedHeaderRow', 'suggestedUnitRow', 'suggestedDataStartRow']) {
      layout[field] = rowNumbers[layout[field] - 1] ?? layout[field];
    }
  }

  return {
    fileName,
    fileType: fromExcel ? 'xlsx' : (/\.csv$/i.test(fileName) ? 'csv' : 'txt'),
    sheetNames: [],
    activeSheetName: '',
    rows,
    rowNumbers,
    totalRows: rowNumbers?.at(-1) ?? rows.length,
    decimalNotation,
    ...layout,
    detectedEncoding: extra.encoding || (fromExcel ? 'XLSX' : 'UTF-8'),
    encodingNotice: extra.encodingNotice || null,
    encodingWarning: content.includes('\uFFFD')
      ? '文件中仍存在无法识别的乱码字符。建议用 Excel 另存为 UTF-8 CSV 或直接导入 .xlsx 文件。'
      : null
  };
}

async function readTextFileFromBrowser(fileOrBytes, fileName) {
  const name = fileName || (fileOrBytes && fileOrBytes.name) || '未命名.csv';
  try {
    let buffer;
    if (fileOrBytes instanceof ArrayBuffer) {
      buffer = fileOrBytes;
    } else if (ArrayBuffer.isView(fileOrBytes)) {
      buffer = fileOrBytes.buffer.slice(fileOrBytes.byteOffset, fileOrBytes.byteOffset + fileOrBytes.byteLength);
    } else if (fileOrBytes && typeof fileOrBytes.arrayBuffer === 'function') {
      buffer = await fileOrBytes.arrayBuffer();
    } else {
      throw new Error('文件对象不可读取。');
    }
    const decoded = decodeTextBytes(new Uint8Array(buffer));
    return parseTextTable(decoded.text, name, decoded);
  } catch (error) {
    const detail = error && error.message;
    throw new Error(`无法读取「${name}」。${detail || '请重新选择有效的 CSV 或 TXT 文件。'}`);
  }
}

function extractPointsFromTable(rows, {
  startRow = 1, tempColIndex = 0, massColIndex = 1, rowNumbers, decimalNotation, numberModes, massUnit, excelPercentages
} = {}) {
  const rawPoints = [];
  const skippedSamples = [];
  let skippedCount = 0;
  let firstMass = null;
  let formattedMassCount = 0;
  const startIndex = dataRowIndex(rows, startRow, rowNumbers);
  const temp = analyzeNumberColumn(rows, tempColIndex, startIndex, {
    declared: decimalNotation, choice: numberModes?.temp, rowNumbers
  });
  const mass = analyzeNumberColumn(rows, massColIndex, startIndex, {
    declared: decimalNotation, choice: numberModes?.mass, rowNumbers
  });
  const numberIssues = [
    ...(temp.unresolved ? [{ kind: 'temp', ...temp }] : []),
    ...(mass.unresolved ? [{ kind: 'mass', ...mass }] : [])
  ];
  if (numberIssues.length) return { rawPoints, validCount: 0, skippedCount, skippedSamples, numberIssues };

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const temperature = readNumericCell(row[tempColIndex], temp.mode);
    const value = readNumericCell(row[massColIndex], mass.mode);
    const formatted = excelPercentages?.get(i)?.get(massColIndex);
    const parsedMass = massUnit === 'g' && value !== null ? value * 1000 :
      massUnit === '%' && formatted !== undefined ? formatted : value;
    if (temperature === null || !Number.isFinite(parsedMass)) {
      skippedCount++;
      if (skippedSamples.length < 5) skippedSamples.push(`第 ${rowNumbers?.[i] ?? i + 1} 行`);
    } else {
      firstMass ??= { row: rowNumbers?.[i] ?? i + 1, raw: row[massColIndex], value: parsedMass };
      if (formatted !== undefined) formattedMassCount++;
      rawPoints.push({ temp: temperature, mass: parsedMass });
    }
  }

  return { rawPoints, validCount: rawPoints.length, skippedCount, skippedSamples, numberIssues, firstMass, formattedMassCount };
}

function guessHeatingRateFromFileName(fileName) {
  const name = String(fileName || '').split(/[\\/]/).pop().replace(/\.(?:csv|txt|xlsx)$/i, '');
  const withUnit = name.match(/(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*(?:k|°\s*c|℃)\s*[_ -]?\s*(?:min(?=$|[^a-z])|分钟)/i);
  if (withUnit) {
    const rate = readNumericCell(withUnit[1], 'comma');
    return rate > 0 ? rate : null;
  }

  const suffix = name.match(/(?:^|[_ -])(\d+(?:[.,]\d+)?)$/);
  const rate = suffix ? readNumericCell(suffix[1], 'comma') : null;
  return COMMON_HEATING_RATES.has(rate) ? rate : null;
}

export {
  decodeTextBytes,
  parseTextTable,
  readTextFileFromBrowser,
  extractPointsFromTable,
  guessHeatingRateFromFileName
};
