import { guessHeatingRateFromText, resolveSheetHeatingRate } from './tgaHeuristics.js';

export function reviewRate(table, mapping, preview, manualValue) {
  const { rate, source } = resolveSheetHeatingRate({
    sheetName: table.activeSheetName, fileName: table.fileName, rows: table.rows, headers: table.headers,
    startRow: Number(mapping.startRow), mappedTempCol: mapping.tempColumnEdited ? mapping.tempColIndex : null
  });
  const warnings = [];
  const fileRate = guessHeatingRateFromText(table.fileName);
  if (source === 'sheet' && fileRate != null && fileRate !== rate) {
    warnings.push(`表名 β=${rate}，文件名 β=${fileRate}，工作表建议为 ${rate} K/min。`);
  }
  const conflict = preview?.rateSource === 'estimated' && source === 'estimated' &&
    Math.abs(preview.suggestedRate - rate) > Math.max(0.01, rate * 0.05);
  if (conflict) warnings.push(`预览估算 β=${preview.suggestedRate}，全表估算 β=${rate}。请按仪器升温程序核对。`);
  const manual = manualValue != null;
  const suggestion = manual && rate != null && Number(manualValue) !== rate ? { rate, source } : null;
  return {
    rateText: manual ? String(manualValue) : conflict ? '' : String(rate ?? ''),
    rateSource: manual ? 'manual' : conflict ? null : source,
    rateNote: warnings.join(' '), suggestion
  };
}
