import { analyzeHeatingRateFromRows, guessHeatingRateFromText } from './tgaHeuristics.js';

export function reviewRate(table, mapping, preview, manualValue) {
  const sheetRate = guessHeatingRateFromText(table.activeSheetName);
  const fileRate = guessHeatingRateFromText(table.fileName);
  const nominal = sheetRate ?? fileRate;
  const source = sheetRate != null ? 'sheet' : fileRate != null ? 'file' : null;
  const estimate = analyzeHeatingRateFromRows(
    table.rows, table.headers, mapping.startRow,
    mapping.tempColumnEdited ? mapping.tempColIndex : null,
    { ...mapping, fallbackTempCol: mapping.tempColIndex, rowNumbers: table.rowNumbers, decimalNotation: table.decimalNotation }
  );
  const warnings = [];
  if (sheetRate != null && fileRate != null && fileRate !== sheetRate) {
    warnings.push(`表名 β=${sheetRate}，文件名 β=${fileRate}，工作表建议为 ${sheetRate} K/min。`);
  }
  const missingUnit = estimate.timeColIndex >= 0 && !estimate.hasKnownUnit;
  if (missingUnit) warnings.push('时间列未注明可识别的单位，请核对秒、分钟或小时，并按仪器设置填写 β。');

  const previewConflict = nominal == null && preview?.rateSource === 'estimated' && estimate.hasKnownUnit &&
    estimate.rate != null && Math.abs(preview.suggestedRate - estimate.rate) > Math.max(0.01, estimate.rate * 0.05);
  if (previewConflict) {
    warnings.push(`预览估算 β=${preview.suggestedRate}，全表估算 β=${estimate.rate}。请按仪器升温程序核对。`);
  } else if (!source && estimate.hasKnownUnit && estimate.verifiedRate == null) {
    warnings.push('未能确认曲线有足够稳定的连续升温段，请按仪器升温程序填写 β。');
  }
  const verified = estimate.verifiedRate;
  const measuredConflict = nominal != null && verified != null &&
    Math.abs(verified - nominal) > nominal * 0.1 + Number.EPSILON * Math.max(verified, nominal) * 8;
  if (measuredConflict) {
    const deviation = ((Math.abs(verified - nominal) / nominal) * 100).toFixed(1);
    warnings.push(`标称 β=${nominal} K/min，曲线估算 β=${verified} K/min，相差 ${deviation}%。请核对仪器升温程序。`);
  }
  const manual = manualValue != null;
  const rate = nominal ?? (previewConflict ? null : verified);
  const suggestion = measuredConflict && Number(manualValue ?? nominal) !== verified
    ? { rate: verified, source: 'estimated' }
    : manual && nominal != null && Number(manualValue) !== nominal ? { rate: nominal, source } : null;
  return {
    rateText: manual ? String(manualValue) : String(rate ?? ''),
    rateSource: manual ? 'manual' : source ?? (rate == null ? null : 'estimated'),
    rateNote: warnings.join(' '), suggestion
  };
}
