# Stockvia 手机与平板响应式交付报告

验证日期为 2026-12-01。范围是 Stockvia 正式入口 `/` 和开发样本 `/sample` 的 Retail & Wholesale 桌面、平板与手机体验。

## 手机体验与功能覆盖

| 工作区 | 手机端呈现与操作 | 验证范围 |
|---|---|---|
| 经营概览与通知 | 保留靠前的经营决策摘要、库存待办与采购入口。营收图表减少日期标签，可触控查看数据点，并保留完整数据表。通知可从页头打开。 | 检查概览、通知面板和新版本提醒。 |
| 商品与库存 | 商品卡片可换行展示名称，商品详情使用单栏。库存表在手机上显示逐条标记字段，适合逐件核对。需要横向比较的表格在表内滚动。保留商品变体、图片管理、库存流水、批次、有效期和报废入口。 | 检查商品查询、分页、图片失败状态、库存各视图、批次报废和库存调整表单。图片写入依赖现有服务。 |
| 库存待办与交易洞察 | 继续从库存页查看紧急事项并进入待办，现有推荐详情与审核流程沿用。保留财务模拟、预测、库存风险、购物篮、促销机会及交易信号。 | 检查库存待办、审批、财务金额与件数、四个洞察视图，以及实际记录与估计的区分。 |
| 采购、报价与供应商 | 采购计划和审核保留原流程。比价卡片、搜索与复杂表单改为适合窄屏的布局，保留供应商档案、消息草稿、原始对话及人工交接。 | 检查采购阶段、已确认报价、调整后复核和审批、合同供应商议价限制及人工 WhatsApp 草稿。 |
| 订单、收货与索赔 | 可从底部直接进入订单。时间线换行，收货弹窗保留关闭与提交控件，按现有业务逻辑处理实际收货、质量核对、部分收货、批次及索赔。 | 检查物流刷新、付款条款、部分收货、异常与多批次核对、供应商询问以及报废详情。 |
| 销售、报告与集成 | 保留销售交易及分组浏览、业务报告、POS 和数据库集成、导入诊断与产品映射入口。 | 检查销售和报告子页、旧 POS 链接重定向、导入记录及集成未接通状态。 |
| 身份、权限与设置 | 手机页头显示当前商家，保留语言、通知及现有登录入口。导航使用已授权页面列表。设置继续提供用户、通知和代理权限入口。 | 检查三种语言切换、Owner／Staff 页面可见性、加载、登录入口、连接失败、权限拒绝及空结果。 |

## 跨设备架构

```mermaid
flowchart LR
  desktop["桌面侧栏"] --> routes["工作区路由与现有权限"]
  mobile["手机底部导航"] --> routes
  directory["更多 · 授权页面目录"] --> routes
  routes --> screens["同一套业务界面、状态和三语言资源"]
  screens --> retail["正式入口 / · 现有 Retail API"]
  screens --> sample["开发入口 /sample · 已标记的样本"]
  classDef stockvia fill:#172A43,color:#FFFFFF,stroke:#FFD95A
  classDef entry fill:#FFD95A,color:#172A43,stroke:#172A43
  class routes,screens stockvia
  class desktop,mobile,directory entry
```

紧凑模式在宽度 ≤800px 启用，也覆盖宽度 ≤1024px、高度 ≤500px 的横向屏幕。主要入口为概览、库存、采购、订单与更多，库存待办沿用库存入口。768px 平板使用紧凑导航，1024px 常规高度保留桌面侧栏并调整内容栅格。按钮和主要触控区按手机操作放大，底栏与弹窗计入设备安全区。弹窗随视觉视口调整可用高度，保留原有原生对话框焦点行为。所有尺寸共用 Markdown 图中所示的业务屏幕和权限来源。

## 修改文件

- [正式入口](../app/src/app/page.tsx)和[开发入口](../app/src/app/sample/page.tsx)加载共享响应式样式和视口设置。
- [响应式样式](../app/src/ui/retail/responsive.css)、[手机导航](../app/src/ui/retail/mobile-navigation.tsx)、[正式工作区](../app/src/ui/retail/live-workspace.tsx)与[样本工作区](../app/src/ui/retail/workspace.tsx)负责导航、页头、布局和内容缩放。
- [通用界面](../app/src/ui/retail/view.tsx)、[正式表格与表单](../app/src/ui/retail/live-controls.tsx)、[样本表格](../app/src/ui/retail/operations-shared.tsx)、[营收图表](../app/src/ui/retail/revenue-chart.tsx)和[翻译资源](../app/src/ui/retail/messages.json)共享可读性与触控改进。
- [Next.js 配置](../app/next.config.ts)关闭开发指示浮标，避免挡住底部概览入口。
- [手机浏览器用例](../app/e2e/retail-mobile.spec.ts)、[业务回归](../app/e2e/retail.spec.ts)与 [Retail Playwright 配置](../app/playwright.retail.config.ts)可以重复验证开发样本和正式入口的受控 API 流程。

## 测试范围与复现

本地启动 Next.js 开发服务器，在 Playwright 驱动的 Windows Chrome 中验证。30 个开发样本路由及子页通过 390×844 英文检查及 320×680 的三语言检查。跨尺寸抽查概览、库存、库存待办、采购比价和设置，覆盖 320×680、360×780、375×667、390×844、430×932、768×1024、1024×768、844×390 横屏与 1440×960。浏览器检查文档宽度，并操作底栏、更多菜单、通知、语言、角色和重点业务表单。另以触控操作检查营收图表、明细数据表、用户编辑弹窗和底部概览入口。桌面业务回归包含 1100、1280 和 1440px。目视抽查了概览、批次与采购比价。

手机浏览器套件通过 22 项，包含 19 项业务回归和 3 项手机专项。桌面业务回归覆盖相同的 19 项。测试发现的批次、采购比价和用户列表横向溢出均在复测中通过。生产构建、类型检查及模块依赖检查通过。单元与回归测试共 486 项通过，外部 PostgreSQL 套件的 8 项在缺少测试连接时跳过。

从 `app` 目录运行下列命令。配置使用本地开发服务器或自行启动。可通过 `STOCKVIA_E2E_URL` 指定已有开发地址，通过 `STOCKVIA_E2E_CHROMIUM` 指定已安装的 Chromium／Chrome。

```powershell
npm.cmd run check
npm.cmd run build
npx.cmd playwright test --config playwright.retail.config.ts
$env:STOCKVIA_MOBILE_E2E = '1'
npx.cmd playwright test --config playwright.retail.config.ts
Remove-Item Env:STOCKVIA_MOBILE_E2E
```

## 剩余验证与 Backend

- 手机键盘测试通过缩短浏览器视口验证编辑与提交按钮。仍待真实 iOS Safari 和 Android Chrome 验证输入法、系统安全区、惯性滚动与辅助技术。
- 正式入口测试使用受控 API 响应。本地 `/api/retail/v1/session` 仍返回 404。真实登录与持久化、线上订单与索赔、供应商消息、报表、业务连接器和 AI 分析仍需要团队提供 Retail 服务。已有需求见 [Backend Integration Handover](stockvia-backend-integration-handover.md)及 [Retail API 合约](../app/docs/retail-api.md)。
- 本次响应式开发沿用现有 API、身份和业务逻辑。新增集成依赖为零，开发样本仍由原入口和环境约束隔离。
