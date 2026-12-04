import { guessHeatingRateFromFileName, hasNumericRows, parseTextTable } from './fileParser.js';

const READ_OPTIONS = { type: 'array', cellDates: true, cellText: false, cellNF: true, nodim: true };

function getXlsx() {
  if (typeof globalThis !== 'undefined' && globalThis.XLSX) {
    return globalThis.XLSX;
  }
  throw new Error('Excel 解析引擎未加载，请刷新页面后重试。');
}

function matchesFormatCondition(value, condition) {
  const [, operator, limit] = condition;
  const number = Number(limit);
  switch (operator) {
    case '<': return value < number;
    case '<=': return value <= number;
    case '>': return value > number;
    case '>=': return value >= number;
    case '=': return value === number;
    case '<>': return value !== number;
    default: return false;
  }
}

function isPercentFormat(format, value) {
  if (typeof format !== 'string' || !format.includes('%')) return false;
  const sections = [{ percent: false, condition: null }];
  let literal = false;
  for (let i = 0; i < format.length; i++) {
    const char = format[i];
    if (char === '"') literal = !literal;
    else if (literal) continue;
    else if (char === '\\' || char === '_' || char === '*') i++;
    else if (char === '[') {
      const end = format.indexOf(']', i + 1);
      if (end < 0) return false;
      sections.at(-1).condition ??= format.slice(i + 1, end)
        .match(/^(<=|>=|<>|<|>|=)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)$/i);
      i = end;
    } else if (char === ';') sections.push({ percent: false, condition: null });
    else if (char === '%') sections.at(-1).percent = true;
  }
  const numeric = sections.slice(0, 3);
  if (numeric.some(section => section.condition)) {
    const section = numeric.find(section => section.condition && matchesFormatCondition(value, section.condition)) ??
      numeric.find(section => !section.condition);
    return section?.percent === true;
  }
  const index = value === 0 && numeric.length > 2 ? 2 : value < 0 && numeric.length > 1 ? 1 : 0;
  return numeric[index].percent;
}

function parseSheet(XLSX, sheet, name, layoutPreviewRows) {
  const excelPercentages = new Map();
  if (!sheet || !sheet['!ref'] || (sheet['!ref'] === 'A1' && !sheet.A1)) {
    return { ...parseTextTable([], name), excelPercentages };
  }
  const range = XLSX.utils.decode_range(sheet['!ref']);
  // 保留左上角空白行列，使网页端行号与 Excel 保持一致。
  range.s = { r: 0, c: 0 };
  const rows = XLSX.utils.sheet_to_json(sheet, {
    range: XLSX.utils.encode_range(range),
    header: 1,
    raw: true,
    defval: '',
    blankrows: true
  });
  const sourceRows = rows.map((row, r) => row.map((value, c) => {
    if (typeof value === 'number') {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      if (isPercentFormat(cell?.z, value) && Number.isFinite(value * 100)) {
        if (!excelPercentages.has(r)) excelPercentages.set(r, new Map());
        // Decode the stored value, retaining its precision independently of the display format.
        excelPercentages.get(r).set(c, Number((value * 100).toPrecision(15)));
      }
    }
    return value instanceof Date ? value.toISOString() : String(value);
  }));
  return {
    ...parseTextTable(sourceRows, name, { layoutPreviewRows: layoutPreviewRows ?? sourceRows.length }),
    excelPercentages
  };
}

async function toBytes(fileOrBytes) {
  if (fileOrBytes instanceof Uint8Array) return fileOrBytes;
  if (fileOrBytes instanceof ArrayBuffer) return new Uint8Array(fileOrBytes);
  if (ArrayBuffer.isView(fileOrBytes)) {
    return new Uint8Array(fileOrBytes.buffer, fileOrBytes.byteOffset, fileOrBytes.byteLength);
  }
  if (fileOrBytes && typeof fileOrBytes.arrayBuffer === 'function') {
    return new Uint8Array(await fileOrBytes.arrayBuffer());
  }
  throw new Error('无法读取 Excel 文件内容。');
}

function assertXlsxZip(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    throw new Error('请在 Excel 中将文件另存为 .xlsx 工作簿后重新选择。');
  }
}

function excelReadError(name, error) {
  const detail = error && error.message;
  return new Error(`无法读取 Excel 文件「${name}」。${detail || '请重新选择有效的 .xlsx 文件。'}`);
}

async function readExcelFileFromBrowser(fileOrBytes, fileName, sheetName) {
  const name = fileName || (fileOrBytes && fileOrBytes.name) || '未命名.xlsx';
  try {
    const XLSX = getXlsx();
    const bytes = await toBytes(fileOrBytes);
    assertXlsxZip(bytes);

    const workbook = XLSX.read(bytes, { ...READ_OPTIONS });
    const sheetNames = workbook.SheetNames || [];
    if (!sheetNames.length) throw new Error('文件中没有工作表。');

    const activeSheetName = sheetName || sheetNames[0];
    if (!sheetNames.includes(activeSheetName)) throw new Error(`找不到工作表「${activeSheetName}」。`);

    return {
      ...parseSheet(XLSX, workbook.Sheets[activeSheetName], name),
      sheetNames,
      activeSheetName,
      rawBytes: bytes
    };
  } catch (error) {
    throw excelReadError(name, error);
  }
}

async function buildWorkbookId(name, bytes) {
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return 'sha256:' + Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  let hash = 0x811c9dc5;
  for (let index = 0; index < bytes.length; index++) {
    hash = Math.imul(hash ^ bytes[index], 0x01000193);
  }
  return `${name}:${bytes.byteLength}:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function guessExcelHeatingRate(sheetName, fileName) {
  const sheetRate = guessHeatingRateFromFileName(sheetName);
  if (sheetRate !== null) return { rate: sheetRate, source: 'sheet' };

  const fileRate = guessHeatingRateFromFileName(fileName);
  return { rate: fileRate, source: fileRate === null ? null : 'file' };
}

export async function inspectExcelWorkbook(fileOrBytes, fileName, options = {}) {
  const name = fileName || (fileOrBytes && fileOrBytes.name) || '未命名.xlsx';
  try {
    const { previewRows = 120 } = options;
    if (!Number.isInteger(previewRows) || previewRows < 1) {
      throw new Error('预览行数必须是正整数。');
    }

    const XLSX = getXlsx();
    const bytes = await toBytes(fileOrBytes);
    assertXlsxZip(bytes);

    const readOptions = { ...READ_OPTIONS, sheetRows: previewRows };
    if (options.sheetNames) readOptions.sheets = options.sheetNames;
    const workbook = XLSX.read(bytes, readOptions);
    const sheetNames = options.sheetNames ?? workbook.SheetNames ?? [];
    if (!sheetNames.length) throw new Error('文件中没有工作表。');

    const sheets = Array.from(sheetNames, sheetName => {
      const { rows, headers, suggestedDataStartRow, decimalNotation } =
        parseSheet(XLSX, workbook.Sheets[sheetName], name, previewRows);
      const startIndex = Math.max(0, suggestedDataStartRow - 1);
      const hasNumericData = hasNumericRows(rows, startIndex);
      let suggestion;
      if (hasNumericData) {
        suggestion = typeof options.rateResolver === 'function'
          ? options.rateResolver({ sheetName, fileName: name, rows, headers, startRow: suggestedDataStartRow, decimalNotation })
          : guessExcelHeatingRate(sheetName, name);
      }

      return {
        sheetName,
        hasNumericData,
        previewRowCount: rows.length,
        headers,
        suggestedDataStartRow,
        suggestedRate: suggestion?.rate ?? null,
        rateSource: suggestion?.source ?? null
      };
    });

    return { workbookId: options.workbookId ?? await buildWorkbookId(name, bytes), fileName: name, rawBytes: bytes, sheets };
  } catch (error) {
    throw excelReadError(name, error);
  }
}

export async function readExcelSheetsBatch(rawBytes, fileName, sheetNames) {
  const name = fileName || (rawBytes && rawBytes.name) || '未命名.xlsx';
  try {
    if (!Array.isArray(sheetNames) || !sheetNames.length) throw new Error('请至少选择一个工作表。');
    const requestedSheetNames = [...sheetNames];
    const uniqueSheetNames = [...new Set(requestedSheetNames)];
    if (uniqueSheetNames.some(sheetName => typeof sheetName !== 'string')) {
      throw new Error('工作表名称必须是字符串。');
    }

    const XLSX = getXlsx();
    const bytes = await toBytes(rawBytes);
    assertXlsxZip(bytes);

    const workbook = XLSX.read(bytes, { ...READ_OPTIONS, sheets: uniqueSheetNames });
    const allSheetNames = workbook.SheetNames || [];
    const worksheets = workbook.Sheets;
    for (const sheetName of uniqueSheetNames) {
      const sheet = worksheets?.[sheetName];
      // SheetJS 将名为 __proto__ 的工作表存放在工作表集合的原型上。
      const isLoaded = sheet && (
        Object.prototype.hasOwnProperty.call(worksheets, sheetName) ||
        (sheetName === '__proto__' && Object.getPrototypeOf(sheet) !== null)
      );
      if (!allSheetNames.includes(sheetName) || !isLoaded) {
        throw new Error(`找不到工作表「${sheetName}」。`);
      }
    }

    return requestedSheetNames.map(sheetName => ({
      ...parseSheet(XLSX, worksheets[sheetName], name),
      sheetNames: allSheetNames,
      activeSheetName: sheetName,
      rawBytes: bytes
    }));
  } catch (error) {
    throw excelReadError(name, error);
  }
}

function uniqueSheetName(name, index, usedNames) {
  const fallback = `Sheet${index + 1}`;
  const base = String(name == null ? '' : name)
    .replace(/[:\\/?*\[\]\u0000-\u001F\u007F]/g, '')
    .replace(/^[\s']+|[\s']+$/g, '') || fallback;

  let suffix = '';
  for (let count = 2; ; count++) {
    const prefix = base.slice(0, 31 - suffix.length)
      .replace(/[\uD800-\uDBFF]$/, '').replace(/[\s']+$/, '') || fallback;
    const candidate = prefix + suffix;
    const key = candidate.toLowerCase();
    if (key !== 'history' && !usedNames.has(key)) {
      usedNames.add(key);
      return candidate;
    }
    suffix = `_${count}`;
  }
}

function buildExcelBytes(sheets) {
  if (!Array.isArray(sheets) || !sheets.length) throw new Error('至少需要一个工作表。');
  const XLSX = getXlsx();
  const workbook = XLSX.utils.book_new();
  const usedNames = new Set();
  sheets.forEach(({ name, aoa }, index) => {
    const sheetName = uniqueSheetName(name, index, usedNames);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), sheetName);
  });
  const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array', compression: true });
  return new Uint8Array(arrayBuffer);
}

function buildExcelBlob(sheets) {
  const bytes = buildExcelBytes(sheets);
  return new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

export { readExcelFileFromBrowser, buildExcelBytes, buildExcelBlob };
