import { parseTextTable } from './fileParser.js';

function getXlsx() {
  if (typeof globalThis !== 'undefined' && globalThis.XLSX) {
    return globalThis.XLSX;
  }
  throw new Error('Excel 解析引擎未加载，请刷新页面后重试。');
}

function readSheetRows(XLSX, sheet) {
  if (!sheet || !sheet['!ref'] || (sheet['!ref'] === 'A1' && !sheet.A1)) return [];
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
  return rows.map(row => row.map(cell => (cell instanceof Date ? cell.toISOString() : String(cell))));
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

async function readExcelFileFromBrowser(fileOrBytes, fileName, sheetName) {
  const name = fileName || (fileOrBytes && fileOrBytes.name) || '未命名.xlsx';
  try {
    const XLSX = getXlsx();
    const bytes = await toBytes(fileOrBytes);
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
      throw new Error('请在 Excel 中将文件另存为 .xlsx 工作簿后重新选择。');
    }

    const workbook = XLSX.read(bytes, { type: 'array', cellDates: true, cellText: false, nodim: true });
    const sheetNames = workbook.SheetNames || [];
    if (!sheetNames.length) throw new Error('文件中没有工作表。');

    const activeSheetName = sheetName || sheetNames[0];
    if (!sheetNames.includes(activeSheetName)) throw new Error(`找不到工作表「${activeSheetName}」。`);

    const rows = readSheetRows(XLSX, workbook.Sheets[activeSheetName]);
    return {
      ...parseTextTable(rows, name),
      sheetNames,
      activeSheetName,
      rawBytes: bytes
    };
  } catch (error) {
    const detail = error && error.message;
    throw new Error(`无法读取 Excel 文件「${name}」。${detail || '请重新选择有效的 .xlsx 文件。'}`);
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
