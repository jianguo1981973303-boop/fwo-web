# 第二批导入验收与交付记录

验收日期为 2026 年 12 月 5 日。第二批基于已验收的本地提交 `f4fc08a`。

## 两批改动文件

| 批次 | 文件 |
| --- | --- |
| 第一批 | `src/utils/fileParser.js`、`excelAdapter.js`、`importNumbers.js`、`tgaUnits.js`、`tgaHeuristics.js`、`importRates.js`、`importMapping.js`，`src/views/CalculatorView.vue`，`tests/verify_import_batch1.js`、`verify_web.js`，`package.json` 和第一批验收记录。 |
| 第二批 | `src/utils/fileParser.js`、`excelAdapter.js`、`tgaHeuristics.js`、`importMapping.js`，`src/views/CalculatorView.vue`，`tests/verify_import_batch2.js`、`verify_multisheet_excel.js`，`package.json` 和本记录。 |

## 第二批检查

| 检查 | 结果 |
| --- | --- |
| 质量列选择 | 正序和反序均优先选择扣空白质量。覆盖中英文标签、单行和双行 `TG` 质量单位及仪器干扰列。页面标明当前推荐列。 |
| 长文件头 | 分号与制表符文本均通过。用 180 行以上说明验证原始行号、分隔符、双行单位和起始行。无数值文件给出可操作提示。 |
| Excel 百分比 | 原生 `100%` 还原为 `100`。高精度样本按存储精度还原，普通数值、引号内、转义百分号及数值格式分段都已核对。 |
| 克和毫克 | 原始表格保持 `0.012345 g`，计算使用 `12.345 mg`。反复切换单位和列映射仍从原值重新取数。 |
| 工作簿与 FWO | 四炉云杉实测曲线封装为多工作表 XLSX，在生产预览完成筛选选表、追加去重、替换、工作表切换、手动映射、计算和绘图。 |
| 导出 | 回读 4 表 XLSX，确认两种 CSV 带 UTF-8 BOM，PNG 回读尺寸为 1600 × 1050。 |
| 历史 | 使用隔离浏览器配置保存实测实验，导出并恢复 JSON，打开恢复后的 FWO 结果。每炉 3706 个测点，平均值与原实验一致。 |

## 验证结果与边界

- `npm run test:all` 共 59 项通过，0 项失败，实测云杉用例已执行。`npm run build` 通过，0 错误。Vite 仍有既有的 SheetJS 普通脚本提示。
- Edge 158.0.4370.45 生产预览中，1280 px 与 375 px 均通过上述操作。控制台错误和页面异常均为 0，页面及被测面板横向溢出均为 0。
- 独立 Chrome 测试配置首次进入历史保存时，浏览器打开 IndexedDB 的底层存储失败。使用 Edge 的隔离配置完成真实 IndexedDB 保存和 JSON 恢复，应用的历史存储代码及数据结构保持兼容。
- 云杉 ℃ 和双行 K 在 α 0.10–0.80、步长 0.05 的条件下，平均表观活化能均为 **185.81457013 kJ/mol**。来源、测点及对照过程见第一批验收记录。
- 带逗号的数值在逗号分隔 CSV 中需要正确引用。连续升温无法确证时需采用已核实的仪器标称值或手动填写。
