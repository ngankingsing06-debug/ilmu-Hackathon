# Catalog 商品图片接入（2026-12-07）

用户提供的 `Product Image/` 中 35 张 PNG 已按完整商品名称、品牌和规格匹配，并接入网站的默认商品图片。无需在网页中逐个上传。

## 已完成

- 网站资源：`app/public/product-photos/`，35 张 WebP，共 1,174,520 字节，最大单张 57,804 字节。
- 图片保持原始比例，最长边不超过 600 像素，WebP quality 86；原始 PNG 保存在 `Product Image/`。
- 映射：`app/src/ui/product-photos.ts`，同时识别显示名称与数据库的 `SMP-` 前缀名称。
- 展示：`app/src/ui/product-photo.tsx`，Catalog 和使用同一组件的商品缩略图会显示匹配图片，图片替代文本使用对应商品名称。
- 不同规格分别匹配，例如 1 kg / 25 kg 面粉、1 kg / 500 g 可可粉、1 L / 500 ml 罐子。未匹配的商品继续使用原有缺图处理。
- 浏览器内已有的自定义图片仍优先显示。

逐商品对应关系见 [manifest.json](manifest.json)，原图总览见 [contact-sheet.png](contact-sheet.png)。`uploads.json` 记录压缩前后大小；本地 `upload/` 为此前网页上传准备的临时副本，不随本次分支提交，网站使用 `app/public/product-photos/` 中的资源。

## 验证

- 35 个文件名均唯一对应到 `result/demand-forecast/db-export/catalogue.csv` 中的商品；这些名称也与实际线上 Catalog 的 35 个商品一致。
- 35 个网站资源存在且可完整解码，图片尺寸和格式符合预期。
- React 静态渲染验证：35 个 Catalog 图片、35 个带 `SMP-` 前缀名称、35 个 `knownOnly` 缩略图都能匹配正确资源。
- 自定义上传图片优先、不同规格区分、未知商品缺图、原有示意图回退均通过校验。
- TypeScript 类型检查、依赖边界检查通过。
- 本地现有 Next.js 服务 `http://127.0.0.1:3000`：35 个图片 URL 全部返回 HTTP 200 和 `image/webp`，响应字节与资源文件逐一一致。
- 现有界面测试通过：23 个文件、253 项测试（`npm.cmd run test -- src/ui --maxWorkers=1 --reporter=dot`），本地结果日志为 `ui-tests.log`，日志不随分支提交。
- 完整测试套件两次在启动／收集阶段占用约 10–12 GB 内存，未产出测试完成结果，已停止；不能据此声称全套测试通过。首次检查的类型和依赖边界阶段均通过，随后改为运行本次变更相关的界面测试及上述全部图片校验。

## 线上状态

本次按用户要求通过 `catalog-pitch` 分支交付。Vercel CLI 检查结果为未登录，尚未通过 CLI 重新部署到 `stockvia-app.vercel.app`；Git 分支推送后的预览或生产发布取决于仓库现有的部署配置。

本地正在运行的网站已能提供这 35 张资源，可在 `http://127.0.0.1:3000/owner/workspace` 查看商品目录。本次未停止用户原有的本地服务。

用户停止网页操作前，已通过网页保存并确认前 4 个商品的图片；这些只保存在当前浏览器。其余图片以及跨浏览器的默认展示，需要发布本次项目变更后生效。

## 来源与工作记录

图片来源为用户提供的 35 张 PNG；名称和规格来自商品目录及实际 Catalog 页面。对应关系已逐一核对，不采用猜测品牌或规格的模糊匹配。

读取的相关规则和代码包括项目及 app 的 `CLAUDE.md`、`app/AGENTS.md`、Next.js 本地 public-folder 指南、`catalog.tsx`、`product-photo.tsx`、`manage.css`、`language.tsx`、`sample-display.ts`、screens 的 workspace 数据读取代码、项目测试配置及商品目录 CSV。此前网页操作使用 computer-use 技能，现已按用户要求停止。本次静态资源接入没有下载、安装或付费。
