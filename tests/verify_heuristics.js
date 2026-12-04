import { processCurveConversion } from '../src/core/conversion.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  detectTgaColumns,
  estimateHeatingRateFromRows,
  guessHeatingRateFromText,
  resolveSheetHeatingRate
} from '../src/utils/tgaHeuristics.js';

const instrumentHeaders = [
  '时间', '程序温度', '样品温度', '样品气体流速', '系统气体流速', '未减的重量', '基线重量', 'wt%'
];
const rampHeaders = ['时间(min)', '程序温度(℃)', '样品温度(℃)'];
const noEstimate = { rate: null, confidence: 'none', timeUnit: 'unknown' };

function instrumentRows(wtValues) {
  return Array.from({ length: 8 }, (_, i) => [
    i * 0.003333, 40 + i, 38 + i, 20 + i, 40 + i, 14 - i * 0.1, 0, wtValues(i)
  ]);
}

function rampRows(rate, count = 120, timeScale = 1) {
  return Array.from({ length: count }, (_, i) => {
    const minutes = i * 0.003333;
    return [
      (minutes * timeScale).toFixed(6),
      (30 + rate * minutes).toFixed(6),
      (28 + 3 * minutes).toFixed(6)
    ];
  });
}

test('样品温度和扣空白主质量优先，单独返回程序温度列', () => {
  const headers = ['时间', '程序温度', '样品温度', '样品气体流量', '系统气体流量', '未减空白质量', '质量'];
  const rows = [headers, ...instrumentRows(i => 12 - i * 0.1).map(row => [...row.slice(0, 6), row[7]])];
  assert.deepEqual(detectTgaColumns(headers, rows, 2), {
    tempColIndex: 2,
    massColIndex: 6,
    timeColIndex: 0,
    programTempColIndex: 1,
    suggestedMassType: 'mass_mg',
    suggestedTempUnit: 'C'
  });

  const correctedHeaders = [...headers.slice(0, 6), '扣空白后的质量'];
  assert.equal(detectTgaColumns(correctedHeaders, rows, 2).massColIndex, 6);
});

test('仪器八列表中的归一化 wt% 排在未减的重量之后', () => {
  const rows = instrumentRows(i => 1 - i * 0.01);
  assert.deepEqual(detectTgaColumns(instrumentHeaders, rows), {
    tempColIndex: 2,
    massColIndex: 5,
    timeColIndex: 0,
    programTempColIndex: 1,
    suggestedMassType: 'mass_mg',
    suggestedTempUnit: 'C'
  });

  const fractionRows = rows.map(row => [row[2], row[7], row[6]]);
  const fraction = detectTgaColumns(['样品温度', 'wt%', '基线重量'], fractionRows);
  assert.equal(fraction.massColIndex, 1);
  assert.equal(fraction.suggestedMassType, 'mass_mg');
});

test('油页岩样本的空 wt% 和全零基线重量跳过，识别未减的重量', () => {
  const rows = instrumentRows(() => '');
  const columns = detectTgaColumns(instrumentHeaders, rows);
  assert.equal(columns.massColIndex, 5);
  assert.equal(columns.suggestedMassType, 'mass_mg');
  assert.deepEqual(resolveSheetHeatingRate({
    fileName: '油页岩升温速率20 终温1000',
    headers: instrumentHeaders,
    rows
  }), { rate: 20, source: 'file' });
});

test('识别百分制 TG、失重率和开尔文，并滤除 DTG、DSC、热流及空白等干扰', () => {
  const headers = [
    'Temp(K)', 'DTG(%)', 'DSC(mW)', '热流', '样品气体流速', '基线重量', 'blank weight',
    '参比质量', 'weight derivative', 'TG(%)', '未减空白质量'
  ];
  const rows = Array.from({ length: 8 }, (_, i) => [
    300 + i, i, i, i, i, i, i, i, i, 100 - i, 15 - i * 0.1
  ]);
  assert.deepEqual(detectTgaColumns(headers, rows), {
    tempColIndex: 0,
    massColIndex: 9,
    timeColIndex: -1,
    programTempColIndex: -1,
    suggestedMassType: 'tg_percent',
    suggestedTempUnit: 'K'
  });
  const lossRows = rows.map((row, i) => [row[0], i / 10, row[10]]);
  for (const lossLabel of ['失重率(%)', 'Mass loss']) {
    const loss = detectTgaColumns(['Temp(K)', lossLabel, '未减空白质量'], lossRows);
    assert.equal(loss.massColIndex, 1);
    assert.equal(loss.suggestedMassType, 'loss_percent');
  }
  assert.equal(detectTgaColumns(['温度', '剩余质量(%)', '重量']).massColIndex, 2);
  assert.equal(detectTgaColumns(['温度', 'wt%', '未减的重量']).suggestedMassType, 'tg_percent');
});

test('质量列从指定起始行统计，至少五个有限点且存在变化', () => {
  const headers = ['温度', '净重', '质量', 'wt%', '未减空白质量'];
  const rows = [
    [29, 99, 98, 99, 16],
    ...Array.from({ length: 6 }, (_, i) => [
      30 + i, 0, [4, null, ' ', '5', '6.2e0', Infinity][i], 100 - i, 15 - i * 0.1
    ])
  ];
  const columns = detectTgaColumns(headers, rows, '2');
  assert.equal(columns.massColIndex, 3);
  assert.equal(columns.suggestedMassType, 'tg_percent');
  assert.equal(detectTgaColumns(headers, rows).massColIndex, 1);
  assert.equal(detectTgaColumns(headers, rows, 9).massColIndex, -1);
});

test('通用温度优于程序温度，排除炉体和参比，K/min 不作为温标', () => {
  const headers = ['炉体温度', 'Reference Temperature', 'Program Temp(K)', 'T(℃)', 'Time_s', '净质量'];
  assert.deepEqual(detectTgaColumns(headers), {
    tempColIndex: 3,
    massColIndex: 5,
    timeColIndex: 4,
    programTempColIndex: 2,
    suggestedMassType: 'mass_mg',
    suggestedTempUnit: 'C'
  });
  const program = detectTgaColumns(['炉体温度', '参比温度', 'Program Temp(Kelvin)', '重量']);
  assert.equal(program.tempColIndex, 2);
  assert.equal(program.suggestedTempUnit, 'K');
  assert.equal(detectTgaColumns(['温度(开尔文)', '质量']).suggestedTempUnit, 'K');
  assert.equal(detectTgaColumns(['Temperature(K/min)', '质量']).suggestedTempUnit, 'C');
  assert.equal(detectTgaColumns(['T(K)', '温度', '质量']).tempColIndex, 0);
});

test('简单两列表沿用位置兜底，质量信号仍须可用', () => {
  const rows = Array.from({ length: 6 }, (_, i) => [30 + i, String(10 - i)]);
  assert.deepEqual(detectTgaColumns([], rows), {
    tempColIndex: 0,
    massColIndex: 1,
    timeColIndex: -1,
    programTempColIndex: -1,
    suggestedMassType: 'mass_mg',
    suggestedTempUnit: 'C'
  });
  const reversed = detectTgaColumns(['重量', '列 B'], rows.map(([t, m]) => [m, t]));
  assert.equal(reversed.tempColIndex, 1);
  assert.equal(reversed.massColIndex, 0);
  assert.equal(detectTgaColumns(['温度', 'wt%'], rows.map(([t]) => [t, ''])).massColIndex, -1);
});

test('β 文本识别支持单位、显式标签、独立 K 值与常见速率后缀', () => {
  const cases = [
    ['生物质升温速率5 终温600', 5],
    ['生物质升温速率15 终温800℃', 15],
    ['油页岩升温速率20 终温1000', 20],
    ['10K/min', 10],
    ['15℃/min', 15],
    ['20°C/min', 20],
    ['5 K_min', 5],
    ['10K·min⁻¹', 10],
    ['15℃/分钟', 15],
    ['升温速率 10', 10],
    ['升温速率:15', 15],
    ['速率20', 20],
    ['β=10', 10],
    ['beta_15', 15],
    ['5K', 5],
    ['煤样_10K', 10],
    ['联调样本_20.csv', 20],
    ['样品-15.TXT', 15],
    ['样品 20', 20],
    ['样品_2.5.csv', 2.5],
    ['样品-5.26_20.csv', 20],
    ['2026/05/26 生物质25%_15℃/min.xlsx', 15],
    ['β=10 20K/min', 20],
    ['5K β=10', 10],
    ['样品_5K_20.csv', 5]
  ];
  for (const [name, rate] of cases) assert.equal(guessHeatingRateFromText(name), rate, name);
});

test('β 文本识别排除日期、配比、绝对温度和非常见的弱匹配', () => {
  const names = [
    '数据汇总-5.26.xlsx', '2026-05-26_生物质25%_油页岩75%.xlsx', '2026/05/26',
    '2026.05.26', '20260526', '5.26', '05-26', '05-20', '5月26日', '2026-05-20',
    '25%', '75%', '0%', '100%', '70:30', '终温600', '终温800℃', '终温1000',
    '终温1000℃', '终温 20K', '设定温度: 20', '600℃', '800℃', '800K', '样品_13.csv'
  ];
  for (const name of names) assert.equal(guessHeatingRateFromText(name), null, name);
});

test('0.003333 min 采样下四档速率均可估算，120 行时优先回归程序温度', () => {
  for (const rate of [5, 10, 15, 20]) {
    for (const count of [120, 600]) {
      const rows = rampRows(rate, count);
      const trim = Math.floor(count * 0.15);
      for (let i = 0; i < trim; i += 1) {
        rows[i][1] = 700;
        rows[count - 1 - i][1] = 700;
      }
      assert.deepEqual(estimateHeatingRateFromRows([rampHeaders, ...rows], rampHeaders, 2), {
        rate, confidence: 'high', timeUnit: 'min'
      });
    }
  }
  const sampleOnly = rampRows(20).map(([time, , sample]) => [time, sample]);
  assert.deepEqual(estimateHeatingRateFromRows(sampleOnly, [rampHeaders[0], rampHeaders[2]]), {
    rate: 3, confidence: 'high', timeUnit: 'min'
  });
});

test('明确的秒单位和无单位推断均换算为每分钟，明确的分钟单位优先保留', () => {
  const rows = rampRows(15, 120, 60);
  for (const label of ['Time(s)', 'Time_sec', '时间(秒)', '时间']) {
    assert.deepEqual(estimateHeatingRateFromRows(rows, [label, ...rampHeaders.slice(1)]), {
      rate: 15, confidence: 'high', timeUnit: 's'
    }, label);
  }
  assert.deepEqual(estimateHeatingRateFromRows(rampRows(0.8), rampHeaders), {
    rate: 0.8, confidence: 'high', timeUnit: 'min'
  });
});

test('估算检查点数、时间跨度、斜率、R² 和速率范围', () => {
  const rows = rampRows(10);
  assert.deepEqual(estimateHeatingRateFromRows(rows.slice(0, 9), rampHeaders), noEstimate);
  assert.deepEqual(estimateHeatingRateFromRows(rows.map(row => [0, row[1], row[2]]), rampHeaders), noEstimate);
  assert.deepEqual(estimateHeatingRateFromRows(rampRows(-10), rampHeaders), noEstimate);
  assert.deepEqual(estimateHeatingRateFromRows(rampRows(250), rampHeaders), noEstimate);
  const noisyRows = noise => Array.from({ length: 60 }, (_, i) => [
    i, 50 + 10 * i + (i % 2 ? noise : -noise), 80 + 3 * i
  ]);
  assert.deepEqual(estimateHeatingRateFromRows(noisyRows(600), rampHeaders), noEstimate);
  assert.deepEqual(estimateHeatingRateFromRows(noisyRows(35), rampHeaders), {
    rate: 10, confidence: 'low', timeUnit: 'min'
  });
  assert.deepEqual(estimateHeatingRateFromRows(rampRows(13.37), rampHeaders), {
    rate: 13.4, confidence: 'high', timeUnit: 'min'
  });
  assert.equal(estimateHeatingRateFromRows(rampRows(7.8), rampHeaders).rate, 8);
});

test('β 来源严格按 sheet、file、estimated 的顺序回退', () => {
  const input = {
    sheetName: '升温速率:5',
    fileName: '样品_15.csv',
    rows: [rampHeaders, ...rampRows(20)],
    headers: rampHeaders,
    startRow: 2
  };
  assert.deepEqual(resolveSheetHeatingRate(input), { rate: 5, source: 'sheet' });
  assert.deepEqual(resolveSheetHeatingRate({ ...input, sheetName: '终温1000℃' }), { rate: 15, source: 'file' });
  assert.deepEqual(resolveSheetHeatingRate({ ...input, sheetName: '', fileName: '数据汇总-5.26.xlsx' }), {
    rate: 20, source: 'estimated'
  });
  assert.deepEqual(resolveSheetHeatingRate(), { rate: null, source: null });
});


test('小时、分钟和秒还原同一升温程序，显式未知单位等待核对', () => {
  for (const [unit, scale] of [['hours', 1 / 60], ['h', 1 / 60], ['分钟', 1], ['min', 1], ['seconds', 60]]) {
    assert.equal(estimateHeatingRateFromRows(rampRows(2, 120, scale), [`Time(${unit})`, ...rampHeaders.slice(1)]).rate, 2);
  }
  for (const unit of ['ms', 'μs', 'µs', 'us', 'ns', 'day']) {
    assert.deepEqual(estimateHeatingRateFromRows(rampRows(2), [`Time(${unit})`, ...rampHeaders.slice(1)]), noEstimate);
  }
  for (const [name, rate] of [['spruce_05Kmin.csv', 5], ['test_10K_min', 10], ['15K·min⁻¹', 15]]) {
    assert.equal(guessHeatingRateFromText(name), rate);
  }
});

test('明确剩余百分数同时覆盖高含量与低含量，逐点保留 TG', () => {
  for (const header of ['Mass (%)', 'Weight (%)', 'TG (%)']) {
    for (const [first, last] of [[96, 42], [1.8, 0.6]]) {
      const rows = Array.from({length: 7}, (_, i) => [40 + i, first + (last - first) * i / 6]);
      const { suggestedMassType } = detectTgaColumns(['Temp (C)', header], rows, 1);
      const rawPoints = rows.map(([temp, mass]) => ({ temp, mass }));
      const curve = processCurveConversion({ tempUnit: 'C', massType: suggestedMassType, rawPoints });
      assert.equal(curve.ok, true);
      assert.deepEqual(curve.points.map(p => p.tgPercent), rawPoints.map(p => p.mass));
    }
  }
});
