# FWO 活化能计算助手（Web 科研工作台版）

基于原微信小程序 `D:\fwo` 转换的纯前端静态网页版，**100% 复用原版 `core/` 核心算法与 `chartBuilders.js` 图表构建器**，所有计算、文件解析与历史存储均在本地浏览器完成，不上传任何实验数据。

## 核心特性

- **零精度偏差**：原样复用 `core/`（`conversion.js` / `interpolation.js` / `fwo.js` / `pipeline.js` / `mockData.js`），16 项数值验算与原小程序完全一致。
- **拖拽批量导入与自动解码**支持多选或拖入 `.csv` / `.txt` / `.xlsx`，自动识别 UTF-8、UTF-16 与 GB18030（GBK）编码。
- **v1.1 多工作表导入**支持从一个或多个 Excel 工作簿筛选同一样品、同一混合比例下不同升温速率的曲线。单工作表 Excel 直接导入。多工作表 Excel 先预览，再按选中项完整解析，可追加或替换实验数据，追加时自动跳过同工作簿的重复表。
- **响应式科研工作台**：电脑端采用顶部导航与宽屏 8 列结果表、支持图表滚轮缩放/拖拽平移/全屏放大；手机浏览器自动切换底部导航栏与触屏双指缩放。
- **浏览器一键直下导出**：一键下载 4 表 Excel（`.xlsx`，含 Origin 散点表）、带 UTF-8 BOM 的 FWO 汇总/提取温度 CSV，以及 `1600×1050` 纯白底高清 PNG。
- **IndexedDB 本地历史 + JSON 备份恢复**：突破 localStorage 5 MB 限制，支持全部历史实验一键导出/恢复 `.json` 备份。

## 导入多工作表 Excel

1. 上传 `.xlsx`，按样品关键词筛选后勾选不同升温速率的工作表，核对 β 及其来源。估算值带有提醒标签。
2. 选择追加或替换实验数据。继续到第 2 步，核对自动识别的样品温度、主质量列及单位。可手动调整工作表、起始行、列和单位，也可将当前配置应用到其他组实验数据。

## 本地运行与构建

```powershell
Set-Location D:\fwo-web
npm install
npm run dev       # 本地开发预览
npm run build     # 生成可部署的纯静态目录 dist/
npm run preview   # 本地预览生产构建 dist/
```

## 自动化验证

```powershell
npm run test:fwo                # 16 项 FWO 核心数学精度与异常验算
node tests/verify_heuristics.js  # 列映射、单位和升温速率识别
node tests/verify_multisheet_excel.js  # Excel 预览、选表批量解析与兼容读取
npm run test:web                # 6 项 Web 回归，含多工作表导入至 FWO 计算
npm run build                   # 生产构建 dist/
```

使用 `npm run test:all` 可一次运行四组自动化测试。多工作表导入改动还需在 `npm run preview` 下用真实样本验证桌面和 375 px 窄屏的导入、列映射、计算及图表。

## 静态部署

`vite.config.js` 已配置 `base: './'` 与 Hash 导航，构建产物 `dist/` 可直接免费部署至 **GitHub Pages**、**Cloudflare Pages** 或 **Vercel**，无需后端服务器。
