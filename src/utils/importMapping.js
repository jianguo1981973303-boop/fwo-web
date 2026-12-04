import { extractPointsFromTable } from './fileParser.js';
import { analyzeColumnUnits, normalizedColumnName } from './tgaUnits.js';

const COLUMN_NAMES = { temp: '温度', mass: '质量' };

export function checkFileMapping(table, mapping, columnCount = table.headers.length) {
  const { tempColIndex, massColIndex } = mapping;
  const startRow = Number(mapping.startRow);
  const errors = [];
  const temp = analyzeColumnUnits(table, tempColIndex, 'temp');
  const mass = analyzeColumnUnits(table, massColIndex, 'mass');
  const unitConflicts = [
    ...(temp.conflict && !mapping.confirmedUnits?.temp ? [{ kind: 'temp', ...temp }] : []),
    ...(mass.conflict && !mapping.confirmedUnits?.mass ? [{ kind: 'mass', ...mass }] : [])
  ];
  const validColumn = index => Number.isInteger(index) && index >= 0 && index < columnCount;
  if (!Number.isInteger(startRow) || startRow < 1 || startRow > table.totalRows) errors.push('请填写有效的数据起始行号。');
  if (!validColumn(tempColIndex)) errors.push('请选择温度列。');
  if (!validColumn(massColIndex)) errors.push('请选择质量列。');
  if (tempColIndex >= 0 && tempColIndex === massColIndex) errors.push('温度列和质量列不能相同。');

  const extracted = errors.length
    ? { rawPoints: [], skippedCount: 0, skippedSamples: [], numberIssues: [] }
    : extractPointsFromTable(table.rows, {
        ...mapping, startRow, rowNumbers: table.rowNumbers, decimalNotation: table.decimalNotation,
        excelPercentages: table.excelPercentages
      });
  for (const item of unitConflicts) errors.push(`${COLUMN_NAMES[item.kind]}列的两行表头存在单位或信号冲突，请确认。`);
  for (const item of extracted.numberIssues) errors.push(`${COLUMN_NAMES[item.kind]}列有待确认的数字写法。`);
  return { ...extracted, errors, temp, mass, unitConflicts };
}

function columnNames(table) {
  return table.headers.map((_, index) => normalizedColumnName(table, index));
}

function matchColumns(source, target) {
  const sourceNames = columnNames(source.table);
  const targetNames = columnNames(target.table);
  const indexes = {};
  for (const kind of ['temp', 'mass']) {
    const name = sourceNames[source.mapping[kind + 'ColIndex']];
    const label = COLUMN_NAMES[kind] + '列';
    if (!name) return { reason: '来源' + label + '没有真实列名' };
    if (sourceNames.filter(value => value === name).length > 1) return { reason: '来源' + label + '存在重名' };
    const matches = targetNames.flatMap((value, index) => value === name ? [index] : []);
    if (!matches.length) return { reason: '未找到同名' + label };
    if (matches.length > 1) return { reason: '目标' + label + '存在重名' };
    indexes[kind + 'ColIndex'] = matches[0];
  }
  if (indexes.tempColIndex === indexes.massColIndex) return { reason: '目标温度列和质量列相同' };
  return indexes;
}

export function planBatchMapping(source, target) {
  const base = { key: target.key, name: target.name };
  const skip = reason => ({ ...base, status: 'skip', reason });
  if (!target.table || !columnNames(target.table).some(Boolean)) return skip('没有真实表头');
  if (target.mappingConfirmed) return skip('用户已手动调整或确认');
  if (!source.table || !source.mapping) return skip('来源没有可用的列映射');
  for (const kind of ['temp', 'mass']) {
    const unit = analyzeColumnUnits(source.table, source.mapping[kind + 'ColIndex'], kind);
    if (unit.conflict && !source.mapping.confirmedUnits?.[kind]) return skip('来源表仍有单位或信号冲突');
  }
  const indexes = matchColumns(source, target);
  if (indexes.reason) return skip(indexes.reason);
  const temp = analyzeColumnUnits(target.table, indexes.tempColIndex, 'temp');
  const mass = analyzeColumnUnits(target.table, indexes.massColIndex, 'mass');
  if (temp.conflict || mass.conflict) return skip('目标表两行表头有单位或信号冲突');

  const { tempUnit, massType } = source.input;
  const massUnit = massType === 'mass_mg' ? source.mapping.massUnit ?? 'mg' : '%';
  if (temp.unit && temp.unit !== tempUnit) return skip('温度单位不同');
  if (mass.unit && (mass.unit !== massUnit || mass.massType !== massType)) return skip('质量单位或信号不同');
  const missingUnits = [!temp.unit && '温度单位', !mass.unit && '质量单位'].filter(Boolean);
  return {
    ...base,
    status: missingUnits.length ? 'pending' : 'apply',
    reason: missingUnits.length ? '未标注' + missingUnits.join('、') : '',
    mapping: { ...indexes, massUnit },
    input: { tempUnit, massType }
  };
}
