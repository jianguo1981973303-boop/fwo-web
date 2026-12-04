# AGENTS.md — FWO 活化能计算助手（Web 版）

本目录 `D:\fwo-web` 为热重分析（TGA）FWO 等转化率表观活化能计算的**纯前端静态科研工作台**（Vite 6 + Vue 3），由原微信小程序迁移而来。

## 1. 目录与备份边界

- `D:\fwo-web`：当前 Web 版开发源码目录（本仓库）。
- `D:\fwo`：原微信小程序目录，修改 Web 版时**不要改动**。
- `D:\fwo-miniprogram-backup`：原微信小程序的完整只读备份，**禁止修改**。

## 2. 核心架构约定

- **100% 纯浏览器离线计算**：绝不引入后端依赖或把实验数据上传至任何外部服务器。`vite.config.js` 必须保持 `base: './'` 与 Hash 路由（`#/home`、`#/calculator`、`#/result`、`#/profile`），确保构建产物 `dist/` 可零配置部署到 GitHub Pages / Cloudflare Pages / Vercel。
- **冻结核心算法引擎 (`src/core/`)**：
  - `conversion.js`：统一开尔文温度（$T = t + 273.15$），按选定温区首尾计算 $\alpha$，绝不修改原始输入数据。
  - `interpolation.js`：按实测采样顺序取首次跨越温度，不外推，统计多次跨越。
  - `fwo.js`：$\lg\beta$ 对 $1000/T$ 最小二乘回归，$E_\alpha = -k \times 8.314 / 0.4567\ (\text{kJ/mol})$，总体标准差，非正活化能标记 `error`。
  - `pipeline.js`：校验参数与实验数据，串联全流程。
  - `mockData.js`：用 RK4 生成 4 组一级反应模拟实验数据（5、10、15、20 K/min，$E_{\text{true}} = 150.0\ \text{kJ/mol}$，FWO 均值约 `153.87 kJ/mol`）。
- **浏览器适配层 (`src/utils/`)**：
  - `fileParser.js`：CSV / TXT 分隔符与表头自动识别，自动解码 UTF-8 / UTF-16 / GB18030 (GBK)。
  - `excelAdapter.js` 依赖 `public/vendor/xlsx.mini.min.js`（SheetJS 0.20.3，通过 `index.html` 挂载到 `window.XLSX`），支持工作簿预览、按选中工作表批量读取与多表 `.xlsx` 写出。
  - `tgaHeuristics.js` 识别样品温度、主质量列及单位，并按工作表名、文件名、数据估算的顺序解析升温速率 β。
  - `exporter.js`：浏览器原生一键下载 4 表 Excel（含 Origin 散点表）与带 UTF-8 BOM 的两种 CSV；模拟数据必须在导出表头标注 `数据来源: 模拟演示数据`。
  - `storage.js`：基于 IndexedDB（含内存回退）持久化完整实验与原始曲线，支持全库 `.json` 备份导出与恢复。
  - `chartBuilders.js` & `chartRenderer.js`：5 类图配置构建 + 纯白底 Canvas 2D 渲染（含模拟水印与 `1600×1050` 高清 PNG 导出）。
- **响应式页面 (`src/views/` & `src/components/`)**：
  - `HomeView.vue`、`CalculatorView.vue`、`ResultView.vue`、`ProfileView.vue`、`SciChart.vue` 和 `ExcelSheetPicker.vue`。
  - v1.1 的计算向导直接导入文本与单工作表 Excel。多工作表 Excel 可按关键词筛选同一样品、同一配比下的不同 β 曲线，按所选工作表批量解析。追加时按工作簿指纹与工作表名去重。每组实验数据均显示 β 来源，第 2 步可手动调整工作表、列映射和单位。
  - 电脑端显示顶部导航与宽屏表格；`<= 768px` 自动切换移动端底部标签栏。注意 CSS Grid 容器始终使用 `minmax(0, ...)` 且卡片保持 `min-width: 0`，避免窄屏横向溢出。

## 3. 修改后的必跑验证命令

每次修改代码后，必须在 `D:\fwo-web` 下全部通过以下检查：

```powershell
npm run test:fwo                       # 核心算法 16 PASS / 0 FAIL
node tests/verify_heuristics.js         # TGA 列、单位与升温速率识别全部 PASS
node tests/verify_multisheet_excel.js   # 工作簿预览、按表解析与兼容读取全部 PASS
npm run test:web                       # Web 回归 6 PASS / 0 FAIL，含多工作表全链路
npm run build                          # Vite 生产构建 dist/，0 错误
```

`npm run test:all` 可一次运行四组自动化测试。修改导入向导后，用真实工作簿在本地生产预览验证桌面与 375 px 窄屏的选表、追加去重、替换、列映射、计算及图表。检查控制台和页面异常，并确认各步骤及选表弹窗无横向溢出。

## 4. 后续扩展建议

- 拓展 **KAS / Friedman** 等动力学方法时：在 `src/core/` 新增独立拟合模块，通过 `config.method` 传入 `pipeline.js`，结果页/图表/导出按 `method` 切换公式与坐标轴；历史记录缺省仍按 `FWO` 兼容。
- 动手扩展大型页面功能前，建议将 `CalculatorView.vue`（按 4 个步骤）和 `ResultView.vue`（按表格/图表/预警面板）拆分为更小的子组件。
- 若需向 ChatGPT 网页端上传源文件，仅上传 `src/`、`tests/verify_*.js`、`index.html`、`package.json`、`vite.config.js`、`README.md`、`AGENTS.md`；不要上传 `node_modules/`、`dist/`、`package-lock.json` 和 `public/vendor/xlsx.mini.min.js`。
