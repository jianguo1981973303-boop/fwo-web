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
  - `pipeline.js`：参数与炉次校验、串联全流程。
  - `mockData.js`：RK4 一级反应四炉模拟（5、10、15、20 K/min，$E_{\text{true}} = 150.0\ \text{kJ/mol}$，FWO 均值约 `153.87 kJ/mol`）。
- **浏览器适配层 (`src/utils/`)**：
  - `fileParser.js`：CSV / TXT 分隔符与表头自动识别，自动解码 UTF-8 / UTF-16 / GB18030 (GBK)。
  - `excelAdapter.js`：依赖 `public/vendor/xlsx.mini.min.js`（SheetJS 0.20.3，通过 `index.html` 挂载到 `window.XLSX`），支持多工作表读取与多表 `.xlsx` 写出。
  - `exporter.js`：浏览器原生一键下载 4 表 Excel（含 Origin 散点表）与带 UTF-8 BOM 的两种 CSV；模拟数据必须在导出表头标注 `数据来源: 模拟演示数据`。
  - `storage.js`：基于 IndexedDB（含内存回退）持久化完整实验与原始曲线，支持全库 `.json` 备份导出与恢复。
  - `chartBuilders.js` & `chartRenderer.js`：5 类图配置构建 + 纯白底 Canvas 2D 渲染（含模拟水印与 `1600×1050` 高清 PNG 导出）。
- **响应式页面 (`src/views/` & `src/components/`)**：
  - `HomeView.vue`、`CalculatorView.vue`、`ResultView.vue`、`ProfileView.vue`、`SciChart.vue`。
  - 电脑端显示顶部导航与宽屏表格；`<= 768px` 自动切换移动端底部标签栏。注意 CSS Grid 容器始终使用 `minmax(0, ...)` 且卡片保持 `min-width: 0`，避免窄屏横向溢出。

## 3. 修改后的必跑验证命令

每次修改代码后，必须在 `D:\fwo-web` 下全部通过以下检查：

```powershell
npm run test:fwo   # 核心算法 16 项数值精度与异常验算（必须 16 PASS / 0 FAIL）
npm run test:web   # Web 编码解码、Excel/CSV 导出、存储备份与 Canvas 渲染测试（必须 5 PASS / 0 FAIL）
npm run build      # Vite 生产构建 dist/（必须 0 错误）
```

## 4. 后续扩展建议

- 拓展 **KAS / Friedman** 等动力学方法时：在 `src/core/` 新增独立拟合模块，通过 `config.method` 传入 `pipeline.js`，结果页/图表/导出按 `method` 切换公式与坐标轴；历史记录缺省仍按 `FWO` 兼容。
- 动手扩展大型页面功能前，建议将 `CalculatorView.vue`（按 4 个步骤）和 `ResultView.vue`（按表格/图表/预警面板）拆分为更小的子组件。
- 若需向 ChatGPT 网页端上传源文件，仅上传 `src/`、`tests/verify_*.js`、`index.html`、`package.json`、`vite.config.js`、`README.md`、`AGENTS.md`；不要上传 `node_modules/`、`dist/`、`package-lock.json` 和 `public/vendor/xlsx.mini.min.js`。
