# FWO 活化能计算助手（Web 科研工作台版）

基于原微信小程序 `D:\fwo` 转换的纯前端静态网页版，**100% 复用原版 `core/` 核心算法与 `chartBuilders.js` 图表构建器**，所有计算、文件解析与历史存储均在本地浏览器完成，不上传任何实验数据。

## 核心特性

- **零精度偏差**：原样复用 `core/`（`conversion.js` / `interpolation.js` / `fwo.js` / `pipeline.js` / `mockData.js`），16 项数值验算与原小程序完全一致。
- **拖拽批量导入 + 自动 GBK 解码**：支持多选或拖入 `.csv` / `.txt` / `.xlsx`，自动识别 UTF-8、UTF-16 与 GB18030(GBK) 编码，支持多工作表 Excel 切换与列映射一键复用。
- **响应式科研工作台**：电脑端采用顶部导航与宽屏 8 列结果表、支持图表滚轮缩放/拖拽平移/全屏放大；手机浏览器自动切换底部导航栏与触屏双指缩放。
- **浏览器一键直下导出**：一键下载 4 表 Excel（`.xlsx`，含 Origin 散点表）、带 UTF-8 BOM 的 FWO 汇总/提取温度 CSV，以及 `1600×1050` 纯白底高清 PNG。
- **IndexedDB 本地历史 + JSON 备份恢复**：突破 localStorage 5 MB 限制，支持全部历史实验一键导出/恢复 `.json` 备份。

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
npm run test:fwo  # 16 项 FWO 核心数学精度与异常验算
npm run test:web  # Web 编码解码、Excel/CSV 导出、IndexedDB/JSON 备份与图表渲染测试
```

## 静态部署

`vite.config.js` 已配置 `base: './'` 与 Hash 导航，构建产物 `dist/` 可直接免费部署至 **GitHub Pages**、**Cloudflare Pages** 或 **Vercel**，无需后端服务器。
