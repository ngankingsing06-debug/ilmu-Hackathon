# Stockvia 原始仓库审查与后端集成报告

审查日期 2026-12-01  
范围：Desktop Web、历史需求、应用及服务代码、数据库、AI 能力与测试契约

## 1. 结论

1. **原始实现仍在。** ZIP 的 436 个文件全部在当前工作区找到，422 个逐字节一致，14 个同路径内容有变化。`app/src/packages` 的 124 个原始文件均一致，其中含 15 个 SQL 迁移与相应包测试。Bakery 体验在 `/legacy` 及旧子路由，新版 Desktop 在 `/`，`/sample` 为独立的开发样本。
2. **当前仓库缺少 Retail v1 服务端。** 新版已定义 HTTP 会话、读取、命令、上传及导出契约。原始 Next HTTP 路由是 `/api/commit` 与 `/api/heartbeat`，其他能力主要在 Server Actions 和 TypeScript 模块。两套契约的语义不同。
3. **接入门槛是商家隔离、SKU 模型、库存权威及精确收货。** 原库按单一 Bakery 运作，采购与库存使用 ingredient，销售使用 product。零售闭环须明确 SKU、订单行、批次、单位和外部交易来源。沿用 Bakery 自动结清订单或叠加两次库存扣减会损害账面准确性。
4. **现有算法和人工复核值得优先复用。** POS 解析、缺失日处理、售罄校正、替代、下滑、组合、补货数学、草稿、收货核验、废弃与退货期限均有原始实现。先以适配器接入已有规则，按 Retail 语义更换数据输入及持久化边界。

### 审查范围与依据

- ZIP SHA-256 为 `B65CBED2C57CF505B0E9E5F123FF7039E86A4D0445D7A4581A61F39D9D64B666`。将 ZIP 解到工作区外独立临时目录，按相对路径和内容哈希比对所有原始文件，统计排除目录。
- 读取 [原始计划](00-original-plan.md)、[Proposal](proposal.md)、[Interaction Design](interaction-design.md)、[Grilling Log](grilling-log.md)、[Glossary](GLOSSARY.md)、[ADR](docs/adr/)、[原后台规格](../app/.scratch/bake-day-mvp/spec.md)、[原前端规格](../app/.scratch/frontend/spec.md)、[后台交接](../app/.scratch/frontend/backend-handoff-2026-11-29.md)、历史评审、原型目录及当前 [Retail walkthrough](retail-desktop.md) 和 [Retail API](../app/docs/retail-api.md)。原型用于确认预期交互，功能状态以代码和测试为准。
- 用户最新确认的 AI-first、Retail & Wholesale、Desktop、真实数据和人审优先于旧文档。附件的开发指令、项目安排、设计及时间线属于历史证据。原始初稿包含自动付款和物流，[ADR 0003](docs/adr/0003-agent-prepares-human-sends.md) 将旧 MVP 定为准备草稿、店主发送和登记支付状态。
- 此次为静态审查。阅读测试及其历史结果，未运行应用、未连接后台或数据库、未调用 ILMU、供应商或 POS。工作区内仅新增本报告。

### 差异清单

| 范围 | 14 个同路径更新文件 |
| --- | --- |
| 文档 | `README.md`、`app/README.md` |
| 路由入口和样式 | `app/src/app/page.tsx`、`layout.tsx`、`globals.css`、`tokens.css`、`staff/layout.tsx` |
| 旧示例入口与会话 | `app/src/app/actions.ts`、`demo-store.ts`、`session.ts` |
| 测试 | `app/e2e/demo.spec.ts`、`enter.ts`、`sandboxes.spec.ts`、`app/src/app/tokens.test.ts` |

新增内容主要在 `app/src/ui/retail`、`app/src/retail`、新版/旧版衔接路由、样本商品图、Retail 接口文档和 Playwright 测试。

## 2. Requirement Traceability Matrix

**P** 指 Proposal，**I** 指 Interaction Design，**Q** 指 Grilling Log，**B** 指后台规格，**F** 指前端规格。**P0** 是真实商家首条闭环门槛，**P1** 是应保留的业务能力，**P2** 可延后，**归档** 表示继续保留在旧范围。新版「有界面／契约」表示仓库具备该客户端能力。

| ID | 原始需求与证据 | 原始实现 | Stockvia 状态与处理 |
| --- | --- | --- | --- |
| R01 | 店主与员工真实身份（P §5 M6，I §6，Q18） | 电话密码、员工 PIN、scrypt、锁定、签名及凭证变更后的会话版本校验；旧入口仍是样本角色 | 新版会话、登录和 User Management 有契约；接真实成员、凭证与会话。P0 |
| R02 | 员工隔离成本、利润、配方（P §5 M6，Q18/Q27/Q28，ADR 0006） | 数据库角色、列权限、受限投影、recipe RLS | UI 依据 sections/actions；补服务端租户与字段级投影，包括搜索、通知和导出。P0 |
| R03 | 门店、供应商及单位设置（I §0.5，B/F） | 供应商 WhatsApp、退货时限、原料包装、合约价 | 供应商、用户、报价及包装浏览有 UI；补可验证换算、MOQ 和退货期限。P0/P1 |
| R04 | 零售商品主数据（最新产品） | 可销售 Bakery product 与原料 ingredient 分离 | SKU、条码、品牌、分类、归档及变体有 UI；补商家级 SKU、外部 ID、单位和主数据写入权。P0 |
| R05 | 账面、可用库存及调整（P §5 M2，I §0.5） | 原料库存流水、可用量、调整检查 | Inventory 有存量、批次、流水及调整表单；接 SKU 级权威流水并区分待检、可售、预留。P0 |
| R06 | 临期 Use First（P §5 M2，I §0.5，Q27） | 店主 useFirst、员工不暴露配方可推断量的 expiringSoon | 批次、库存待办及 FEFO 建议有 UI 和示例；接零售精确批次与角色范围。P0 |
| R07 | Waste 数量、原因与纠正（I §0.5，F） | 废弃、报告、并发保护、旧版短时撤销 | 写销表单带批次及账面数量；补正式原因、证据、过账及补偿流水。P0 |
| R08 | 收货对 PO、差异、人工更正（I §3，F） | 原单据、订单差异、逐行复核、加删行及人工确认 | 新版可填实收、批号、到期；接精确 PO 行、部分收货、拆批、拒收和差异。P0 |
| R09 | 品质与过期、仅接受量入库（P §6，I §3） | 收货规则、人工确认及数据库原子关闭交付 | 新版缺正式待检和拒收流程。先完成桌面人工验收，待检量保持为不可售。P0 |
| R10 | 票据／品质／标签三类视觉识别（P §6，B 33） | mock、ILMU、人工 fallback；旧 demo 支持按配置路由实拍 | Retail 缺图片收货接口。复用适配器、验证规则和人工接手，独立于首条闭环。P1 |
| R11 | 现场交还、事后索赔及照片（I §3.6，Q10+/Q16） | 旧收货 UI 有两种处理，returns 服务从关闭交付生成草稿；证据存储支持签名链接 | 可准备关联商品／批次的询问；缺持久化现场交还、正式索赔和证据链。P1 |
| R12 | 退货时限、补发、退款、抵扣（I §5，B 11） | 校验供应商时限及申请、回复与 remedy 状态 | 有草稿、会话、模拟器及报表契约；补正式退货登记、库存去向与实际财务对账。P1 |
| R13 | POS CSV、原始收据、反馈与更正（I §0.5，Q19，B 13） | 可配置表头、MYT、分组行、折扣处理及去重；有 unknown、skipped、changed 诊断 | 当前 CSV 走 history-only，通用响应缺详细结果和替换预览；复用解析并接正式导入。P0 |
| R14 | POS 同步及 CSV fallback（Q19，最新产品） | 原 MVP 为 CSV，未找到自动连接器 | 有数据来源、同步、映射界面；实现一个入口与任务记录，跨来源去重。P0/P1 |
| R15 | POS 历史和扣库存（初稿 §2，最新产品） | 生产扣原料与 POS 导入分离 | 正式收银留给现有 POS；类型保留 completeSale。先选唯一库存权威，自管销售另行实现原子过账。P0 |
| R16 | 销售日报、热销与缺少数据提示（I §0.5，Q28，交接 §12） | dayCounts、daySummary、datesWithSales | Dashboard、Sales、Reports 已有读取；补最后成功同步、覆盖区间、缺失日和收入裁剪。P0/P1 |
| R17 | 实际售罄、损失估算与曲线（P §7，I §0.5，Q17/Q29） | soldOutAt、estimateDemand、lostSales 依赖产出／供应基数和时段 | Forecast 与可选 tradingSignals；缺真实售罄细节。使用商品可售事件和 POS 时间，区分实际、预测及损失估算。P1 |
| R18 | 同星期、节庆与趋势（P §7，Q12，B 18–21） | 确定性预测、缺失日排除、节庆和生产 3-of-4 门槛 | 有预计区间和数据不足界面；零售换用采购前置期、缓冲、缺货删失和活动日历。P1 |
| R19 | 替代购买（P §7，Q17，B 22） | findSubstitutions 比较同一时间窗口和重复天数 | 有可选 tradingSignals，需结构化对照、类目和证据窗口。避免从组合或一次同步变化推断替代。P1 |
| R20 | 长期下滑（P §7，Q12，B 23） | findDeclines，含缺失周回归 | 已有短期低动销和可选交易信号；接四周对四周与供货校正。P1 |
| R21 | 商品组合及活动建议（I §0.5，Q12，B 24） | findBundles 算关联；营销文案、用户关闭及频控属于体验要求 | Market basket 有 support/confidence/lift 和两商品模拟预填；补持久建议、去重和可售校验。P1 |
| R22 | Predictive Restocking（P §7，B 25，Q19） | planPurchases 包含净需求、现存、在途、安全库存和包规 | 采购审阅已有契约；将原料预测替换为 SKU 需求并使用确认在途及有效报价。P0/P1 |
| R23 | 比价、议价、合约限制（P §5 M5，B 26/29） | 历史价、合约供应商过滤、分组、包规及议价模板 | 有报价比较、RFQ 和草稿界面；补有效期、阶梯折扣、运费、合约与交期证据。P0/P1 |
| R24 | 店主调整并批准（初稿 §4，I §5，B 26） | 原晚间批量草稿、重算、确认、标发与取消 | 新有版本化方案、重算与审批；正式库支持多个独立草稿和并发保护。P0 |
| R25 | 订单履约与实际收货（I §5，最新产品） | 旧状态较少，关闭交付可按旧匹配规则标 received | 新有部分收货、支付、物流、执行投影；订单行累计实收决定完成，外部状态独立。P0 |
| R26 | 人审及发送草稿（I §5，B 28–30，ADR 0003） | 订单、议价和退货模板与 WhatsApp 链接 | 新版复制草稿、显示关联会话；复用模板，记明人工发送和证据来源。P1 |
| R27 | 记录付款而非移动资金（B 27，ADR 0003） | 未付、已付、月结与到期日 | 有支付投影，缺新版人工登记与对账命令。真实支付单独决策。P1 |
| R28 | 例外优先及 AI 库存待办（I §5，最新产品） | 旧 Owner Today 把退货和售罄放在前面 | 新版 Inventory 摘要、队列及通知成熟；样本会计算。接真实可重算的全量待办、版本和解决事件。P0/P1 |
| R29 | 促销、FEFO、转仓、捐赠、批量销售和财务影响（最新产品） | 组合、废弃、退货等部分能力 | 有策略与模拟器。采购审批、业务证据与实际执行状态分别接入。P1/P2 |
| R30 | 利润、库存、采购、恢复及废弃报告（P §5，I §11，最新产品） | 销量、废弃、采购金额及部分估算 | 有报表导出、估计与实际标签；实现成本口径、期间基线和对账事件。P1 |
| R31 | 自动商品图和人工上传（最新产品） | 找到收货证据照片与视觉识别，未找到原商品目录搜图服务 | 候选、匹配、许可核验、上传和 fallback 有 UI；先接商家图及统一 CDN，外部来源另接。P1 |
| R32 | 三语与供应商原文（I §9，最新产品） | 旧 UI 英文，中文及马来文属路线图 | 有桌面字典、浏览器偏好及语言请求；解释与翻译服务接入，账号同步需 profile。P1 |
| R33 | 演示隔离、重置及验收（I §8–10，B 32，F） | PGlite、生成数据、模拟日、旧沙盒和测试 | `/legacy` 保留，`/sample` 仅开发，正式页有独立失败反馈；部署做沙盒隔离。P0 |
| R34 | 配方、生产耗用、排烘焙及额外批次（I §4，Q14/15/29） | bake-plan、SQL 与更正流程 | 保留在历史产品范围。审计／事务模式可复用。归档 |
| R35 | Mobile PWA、离线 outbox、硬件等（I §7/§9，Q3/Q5/Q17，ADR 0001/0005） | 旧版移动取向 UI；多项功能属路线图 | Desktop 优先。Mobile 与离线恢复另审，顾客监控与专用盘点硬件不在当前范围。P2／归档 |

## 3. Backend Compatibility Review

### 已有入口和复用范围

| 类型 | 仓库证据 | 接入建议 |
| --- | --- | --- |
| HTTP | [POST /api/commit](../app/src/app/api/commit/route.ts) 是旧 Undo 离开页面时的补提交，分派烘焙、废弃和收货决定。[/api/heartbeat](../app/src/app/api/heartbeat/route.ts) 是旧沙盒保活。 | 供旧应用继续使用。Stockvia 需要独立的契约路由。 |
| Server Actions | [Owner](../app/src/app/owner/actions.ts)、[Staff](../app/src/app/staff/actions.ts) 及 [Receiving](../app/src/app/staff/receive/actions.ts) 绑定旧角色、沙盒和 Screen 门面。 | 复用领域接口和交互参考。旧 Actions 的输入、状态和沙盒身份没有 Retail HTTP 语义。 |
| 较直接复用 | [Forecast](../app/src/packages/forecast/index.ts)、[Insights](../app/src/packages/insights/index.ts)、[Agent templates](../app/src/packages/agent/index.ts)、[Inspection](../app/src/packages/inspection/index.ts)、[ILMU Vision](../app/src/packages/vision/ilmu.ts)、[Photos](../app/src/packages/photos/index.ts)。 | 接输入适配器、行业参数与响应投影。证据、人审、量化依据与隐私规则保持可测试。 |
| 适配后复用 | [Sales](../app/src/packages/sales/index.ts) 解析与历史处理、[Purchasing](../app/src/packages/purchasing/index.ts) 数学与包规、[Stock](../app/src/packages/stock/index.ts)、[Receiving](../app/src/packages/receiving/index.ts) 和 [Returns](../app/src/packages/returns/index.ts) 的规则。 | 迁移领域假设到租户、SKU、订单行、批次和权威事件。接文件解析和报价数学可先行，老 SQL 写入路径需逐项校验。 |
| 权限与部署基建 | [Auth](../app/src/packages/auth/index.ts)、[Sessions](../app/src/packages/db/lib/open.ts)、[Postgres](../app/src/packages/db/lib/postgres.ts) 有凭证、事务角色、PGlite 和 Postgres 适配。 | 复用安全机制与测试。加商家及成员作用域，禁止用示例角色 cookie 获得商家权限。 |
| 新版客户端 | [页面](../app/src/app/page.tsx)、[UI](../app/src/ui/retail/)、[契约](../app/src/retail/contracts.ts)、[客户端](../app/src/retail/service.ts)、[状态](../app/src/retail/live-state.tsx) 已拆分。 | 优先消费现有契约。按 endpoint 实际支持能力开放入口。契约允许的字段或动作须和已部署服务核对。 |

**视觉识别的证据冲突。** README 写着生产入口未调用 ILMU。当前 [Screens 实现](../app/src/packages/screens/index.ts#L179) 还显示旧沙盒可通过 `visionFromEnv` 把实拍送到 ILMU，已知样本照片走样本回复。这里能确认的是有条件的旧沙盒接线。正式 Retail 照片上传、真实识别效果、证据存储和提供方连接仍待验证。仓库中的收货 OCR 和签名取证工具也与商品目录搜图是不同能力。

### 数据、权限与工作流风险

| 风险 | 原行为／证据 | 接入前必须确认 |
| --- | --- | --- |
| G01 · P0 租户隔离 | 原 SQL 无 workspace/merchant/tenant/shop 键。Actor 为角色与名称，数据库在事务切换固定角色。迁移 0010 撤销 Supabase 公共 Data API 角色访问。 | 在每商家隔离库和商家级行隔离之间作出明确决定。无论选择哪一种，业务查询、后台任务、对象存储与导出都要由认证主体推导租户。 |
| G02 · P0 SKU 与金额 | [0001](../app/src/packages/db/migrations/0001_core.sql) 区分 ingredients/products；[0003](../app/src/packages/db/migrations/0003_sales_and_bake_plans.sql) 的销售数量为整数，旧收货与库存有小数。旧 ID 多是 bigint。 | 使用稳定的 Retail ID、单位和 Decimal 或 minor units。支持零售单件、批发箱／包与重量换算，GTIN/SKU 跨来源映射，正确处理 ISO 日期和商家时区。 |
| G03 · P0 库存权威 | POS CSV 与生产耗用分离。当前 Sales UI 固定 history-only。 | 外部 POS 已扣库的交易同步不能重扣库存。自管模式才允许独立销售过账，接收、写销和调拨也须有唯一事件和原子交易。 |
| G04 · P0 收货完成语义 | [Purchasing orders](../app/src/packages/purchasing/orders.ts) 使用 draft/confirmed/sent/received/cancelled。[0011](../app/src/packages/db/migrations/0011_review_round4.sql#L12) 的触发器找同供应商最早的未结订单，对所需原料检查本次交付是否有正数的 delivered_quantity，随后整单标记 received。判断未核对累计接受数量是否达到订购数量。 | PO 行、实收、拒收、待验、批次及剩余数量分别持久化。同供应商同日多订单、部分收货、重复提交和少收未结都要验证。 |
| G05 · P0 多草稿 | 原晚间计划重新生成时可删除旧 draft 集合，依赖单店一晚一组草稿假设。 | Retail 草稿必须按商家、方案、订单和版本隔离。预览无写入副作用，审批重查记录、有效报价和未履约量。 |
| G06 · P0 角色和敏感数据 | 旧样本角色与 Auth 的 currentActor 是两个路径。前端部分读取的售价、收入等为必填。[Retail 契约](../app/src/retail/contracts.ts)。 | 确认 Staff 要读取哪些运营售价、销量和收据字段。被限制的字段需省略、使用安全形状或禁用资源，不用零代替被屏蔽金额。意外 401/403 联动失败反馈。 |
| G07 · P1 时间与数据缺失 | 原 Sell-out 和预测用生产量或 usualDaily，即使有销售记录也不代表完整库存可用时间。 | 增加营业／闭店／缺文件区分、SKU 可用量事件、覆盖窗口、样本数与生成时间。预测缺货、实际售罄和收入损失估计使用不同字段。 |
| G08 · P1 退货和成本回收 | 旧 `returnsFor` 有期限与 remedy 状态，研究样本与财务模拟器输出多为假设。 | 把询问、收货拒收、现场交还、批准索赔、实物补发、退款与供应商抵扣分别记录。支付和库存只能由已确认业务事件推进。 |
| G09 · P0 幂等、导入修正与审计 | 客户端提交 CSRF 与 Idempotency-Key，在当前页对不确定同一命令复用 key。CSV 客户端命令只显示通用成功，旧解析器能区分 skipped/unknown/changed。迁移 0011 将原唯一键从收据号改为收据号加马来西亚营业日。 | 服务端保存请求摘要、命令幂等结果、操作者、对象版本和外部来源。收据 ID 再加入来源系统和外部门店，并确认何时需营业日区分重用号码。导入返回 run ID 和诊断，金额、库存和审批均可安全更正。 |
| G10 · P1 图片来源与访问 | 新版候选图检查许可与包装匹配，上传会携带现有商品 ID 和版本。旧照片包处理私有证据；无搜图提供方。 | 私有证据与目录图分桶或独立策略。商品创建后上传，或提供短时授权的上传会话；保存许可、来源、身份和失效处理。 |

### 原有实现与历史评审的交界

原始第七轮提出的漏传周、分组收据、折扣行、整体判断及单行 OCR 异常已有当前回归测试。迁移团队应验证零售输入下的这些测试，避免将历史报告直接当成当前缺陷清单。真实店铺上线、照片链接、POS 自动接入和沙盒横向扩缩有独立依赖，不能从旧单店流程通过推断。参考 [第七轮测试](../app/src/packages/day/tests/review-round7.test.ts)、[历史后台评审](reviews/2026-11-29-backend-r7.md)、[历史前端评审](reviews/2026-11-29-frontend-r7.md)。

## 4. Missing Features 与责任建议

| 交付能力 | 现状 | 接手方建议 |
| --- | --- | --- |
| 真实商家会话、登录、角色/字段授权 | 原认证和库角色可复用，新版需要 HTTP 服务及租户数据 | Backend + Data，Frontend 校验角色可见字段 |
| SKU 目录、供应商数据、库存批次、流水、订单闭环 | 新版已有多个管理界面；原有表以 Bakery 语义为主 | Backend + Data；明确外部主库与可写性 |
| POS 导入预览、重复／改动诊断、自动同步 | 原解析较完整，新版部分反馈不足，连接器未发现 | POS/Backend，Frontend 补可操作反馈 |
| 部分收货、待检/拒收和过账 | 数量表单与原检查/事务可复用，Retail 事务缺 | Backend + Data，Frontend 抽取桌面验收步骤 |
| 实际售罄、替代、持续下滑及信号细节 | 原算法与新投影可复用，缺租户数据与语义适配 | Analytics/Data；先用规则输出可解释证据 |
| 原因型库存待办、建议接受／重算／结案 | 新版队列、摘要和通知已接客户端契约。官方商家数据投影缺失 | Backend + Analytics，Frontend 维护既有 UX |
| 可追踪的退货、补发、退款、抵扣及证据 | 原状态与截止期可复用，新版能拟稿与模拟 | Backend + Operations |
| 视觉验收、目录图检索、语言分析输出 | 旧 VLM/照片包、新版包图组件和语言契约可复用 | AI/Platform；这些是分开的接口 |
| 报表、估值与导出 | 新版页面与类型已具备，缺已记账数据和对账 | Backend + Data |
| 供应商外联、物流、支付等实际执行 | 草稿与执行状态 UI 有边界；集成未发现 | Provider Integration，安排为独立阶段 |

## 5. API Integration Plan

保留现有同源路径和能力协商。以下为接入建议。读取使用 `GET /read/<resource>`，命令使用 `POST /commands/<command>`。透传 `Accept-Language`，读取响应使用租户作用域及稳定 opaque cursor，命令验证 CSRF、版本、幂等和输入。认证失败返回结构化 401/403，冲突返回 409/412，输入错误返回 422。参见 [现有契约与错误格式](../app/docs/retail-api.md)。

| 阶段 / 接口 | 当前前端契约 | 建议调整及验收 |
| --- | --- | --- |
| A · 会话与团队 | `GET /session`、`GET /sign-in`、`signOut/users/roles/saveUser` | 绑定 workspace、成员、业务日期、币种、时区与 CSRF。实现吊销和角色变更。为团队增加邀请、激活、重置及锁定语义。 |
| A · 目录及供应商 | `products/product/productOptions/productVariants`、`suppliers/supplier/supplierOptions`、`saveProduct/archiveProduct/saveSupplier` | 稳定字符串 ID 和版本，SKU、GTIN、family 确知才关联。明确外部记录的 editable/source、单位换算、库存目标与供应商联系人、退货期限。 |
| B · 库存和调整 | `inventory/batches/movements`、`adjustStock` | 批次 ID、实际可用状态、单位及精度。调整带原因和来源事件。区分待检、不可售、过期、损坏、预留和在途。 |
| B · 销售与导入 | `sales/sale/salesOverview/salesBreakdown`、`integrations/syncRuns/productMappings`、`importSales/syncSales/saveProductMapping` | 先实现 history-only 预览或任务 ID，补接收、跳过、重复、未知、变更及行级原因。确定折扣、退款和拆单的净额。completeSale 和 affect-inventory 等待自管库存范围确认。 |
| C · 入库及采购订单 | `orders/order`、`saveOrder/transitionOrder/receiveOrder` | 当前实收输入含订单版本、行、数量、批号及到期日。建议增收货记录 ID、到货／接受／拒收、待检、原因、确切 lot ID 或每行多批次。物流、收货及库存过账各自确认。 |
| C · 报价及版本化采购 | `quotes/comparison/replenishment/purchasePlans/purchasePlanPreview`、`saveQuote/draftOrderFromQuote/approvePurchasePlan` | 商家级报价记录与版本，含单位、费用有效期、交期依据、确认状态及在途影响。报价实质变更后重新核对。 |
| C/D · 待办及通知 | `stockRecoveryCases/stockRecovery/risks/riskSummary`、`approveRecoveryPlan`、`notifications/notificationPreferences/updateNotification/saveNotificationPreferences` | 返回授权范围内的全量摘要、稳定问题 ID、严重性、证据及版本。审批、执行、结案分开。个人已读和忽略独立于共享问题状态。 |
| D · 分析与促销 | `forecast/basket/tradingSignals/promotionCandidates`、`dismissRecommendation` 类型 | 增数据新鲜度、覆盖范围、营业日与证据快照。交易信号包含对照 SKU、时间窗口及观察／估计标志。推荐关闭需持久化。促销批准、价格发布和实际销售归因各自建模。 |
| D · 报告 | `dashboard/reports/auditEvents`、`GET /exports/report` | 聚合限定租户、角色、期间和时区。区分 actual/estimate、数量和币值，定义估值和对账口径。导出由受权查询及安全 CSV 生成。 |
| E · 消息、索赔及执行 | `draftMessage/supplierConversations`、订单 execution；草稿响应 text/sourceQuoteIds | 首发支持人工发送和留痕。补草稿 ID、附件、来源、验证回复、原文／译文及索赔台账。实际物流、付款和供应商事件按提供方幂等对账。 |
| E · 图像与语言 | `productPhotoCandidates`、`POST /uploads/product-photo`、`Accept-Language` | 目录图及收货证据分别授权。收货证据另设上传、签发和人工复核。保留商品、供应商等业务值与原消息。 |

### 服务端发布原则

- Session 只发布实际可用的 section/action。数据不足返回 insufficient-data 或 unavailable，成功空页表示没有符合条件的记录。正式页面继续与样本隔离。
- 事件记录 tenant、actor、发生时间、action、对象/version、source、correlation ID 和幂等结果。后台任务与外部回调的权限独立校验。
- 用双租户双角色验证 Dashboard、全局搜索、通知和导出，确保从响应、错误和审计信息中均无法取得未获授权的成本或商家记录。

## 6. Recommended Implementation Priorities

| 顺序 | 可分派任务 | 已有材料 | 完成标准 |
| --- | --- | --- | --- |
| **P0-1 数据与权限** | 定库存权威、SKU 映射、商家隔离、单位和 Owner/Staff 字段，接最小会话与读取。 | R01–R05，G01–G03/G06，Auth 和 Retail 契约 | 两商家可各自使用同一外部 ID；角色变更生效，采购价、利润、导出权限可测试。 |
| **P0-2 最小可信数据** | 接真实商品、库存、批次和一条 POS 历史入口，回传任务及诊断。 | R04–R07、R13–R16，Sales parser | 重复导入不重计、不重扣，能追踪未知或变更行，批次与单位可核对。 |
| **P0-3 待办至收货闭环** | 用确定性规则生成过期、低库存和补货待办，绑定真实报价、方案和订单行。 | R06–R09、R22–R25、R28，原采购算法及现 UI | 店主直达预填方案，旧版本审批被拒；员工分批收货，仅实际接受量入库，队列随后更新。 |
| **P1-1 零售分析** | 接 Forecast、Sell-out、Substitution、Decline、Basket。 | R17–R21，原 forecast/insights 及回归夹具 | 缺测、冷启动及不确定性清晰；预测可回测，替代有重复和对照证据。 |
| **P1-2 质检证据与退货** | 接 ILMU 的票据、品质及效期提示，完成供应商期限、现场交还、后续索赔和对账。 | R07–R12，Receiving、Inspection、Vision、Photos、Returns | 失败能人工继续，证据仅授权访问，拒收不可售，退货与实物和财务分别对账。 |
| **P1-3 经营治理** | 接人工草稿与留痕、通知、报表、图像和后端翻译。 | R26–R32，既有页面与模板 | 原文可见，重复通知可控，实绩与估算明确，商品图有来源。 |
| **P2 可选** | 供应商平台直连、履约／结算及跨设备体验。 | G08、R35、ADR 0003 | 授权、提供方接口与真实对账条件确定后启用。 |

## 7. Test Audit 与集成验收

| 层 | 审阅到的覆盖 | 下一阶段需要验证 |
| --- | --- | --- |
| 数据库及领域 | [DB tests](../app/src/packages/db/tests/) 与 [Day tests](../app/src/packages/day/tests/) 覆盖列权限、整日闭环、废弃、收货及并发。[Postgres 测试](../app/src/packages/day/tests/postgres.test.ts) 无配置会跳过。 | 用隔离测试数据库重跑，增加真实 Retail 路由、跨租户、金额、批量审批和部分收货。 |
| POS 和预测 | [Round 7](../app/src/packages/day/tests/review-round7.test.ts)、[Forecast](../app/src/packages/forecast/tests/)、[Insights](../app/src/packages/insights/tests/) 覆盖缺失日、POS 分组、折扣和分析。 | 用匿名数据补批发小数单位、退款／更正、营业时段、季节活动、缺货窗口。 |
| AI 和消息 | [Vision tests](../app/src/packages/vision/tests/) 及 [Agent tests](../app/src/packages/agent/tests/) 覆盖解析、失败回退、拟稿与外发边界。 | 手动继续验收、证据时间和授权、真实报价关联。未确认的路径不能显示已发送、已支付或已收货。 |
| Retail 契约和浏览器 | [Service tests](../app/src/retail/service.test.ts)、[Retail Playwright](../app/e2e/retail.spec.ts) 覆盖权限、分页、样本边界、三语、待办、审批、草稿和收货。 | 以实际适配器和测试数据库替代受控响应，验证读取、命令、并发和写入后再查询。 |
| 部署与运维 | 现有 npm check/build 与 Playwright；历史评审提供曾经的部署探针和结果。 | 重跑当前版本，验证沙盒隔离、Postgres 连接池、凭证、备份恢复、审计和匿名化对账。 |

**首条端到端用例**：在隔离商家中接入一个零售 SKU 和批发包装，将同一交易导入两次，以真实库存生成低库存或临期待办。店主核对报价并批准版本，员工分两次收货且拒收一部分，库存只增加接受量。重新检查 Inventory、订单、待办、通知与报表。员工及另一商家账号分别验证访问隔离。

## 8. 第一次前端补齐后的 35 项状态

本节更新原始审查时点之后的状态。完整后端需求见 [英文交接文档](stockvia-backend-integration-handover.md)。本地 Retail v1 会话路径实际返回 404。**本轮 Verified 指明示的客户端模块运行；全部正式 Retail 业务集成仍待团队服务。** 可选读取字段用于前端准备及契约测试，团队确认后才能用真实数据。

| ID | 当前前端 | 后端／下一步 |
| --- | --- | --- |
| R01 | 部分完成：登录入口、会话状态、团队基本管理。 | 待真实会话、租户身份、邀请及凭证生命周期。 |
| R02 | 完成：功能入口和动作权限按会话控制。 | 待服务端角色、租户和敏感字段验证。 |
| R03 | 部分完成：供应商、包装及报价；索赔条款可显示。 | 待确认换算、合约及期限数据。 |
| R04 | 完成：商品与变体界面。 | 待 Retail SKU 主库与写入权。 |
| R05 | 完成：库存、流水和调整。 | 待权威流水及交易约束。 |
| R06 | 完成：临期批次、FEFO 和待办导航。 | 待批次与可售状态投影。 |
| R07 | 部分完成：写销、日期/类型筛选、操作者／账面损失／证据／更正引用展示。 | 待审批数据、权威损失与可审计冲销命令。 |
| R08 | 部分完成：常规／部分收货契约、多个批次的离线于服务的页面核对稿。 | 待多批次和部分接收事务；草稿不入账。 |
| R09 | 部分完成：接受量计算、损坏、拒收、待检、异常原因与过期校验。 | 待正式验收、挂起／解挂、现场交还与更正。 |
| R10 | 范围外。 | Computer Vision 和 OCR 本轮不接入，原代码保留。 |
| R11 | 部分完成：收货异常有预填询问，订单可读索赔状态。 | 原始退货模板客户端复用；正式索赔和证据待接。 |
| R12 | 部分完成：实际退货、补发、退款和抵扣分开显示。 | 待索赔、实物与财务事实。 |
| R13 | 部分完成：导入任务诊断、覆盖、异常行和映射入口；保持 history-only。 | 待服务端解析调用及回执与任务对应。 |
| R14 | 完成：同步和商品映射的客户端流程。 | 外部 POS 数据与连接器待接入。 |
| R15 | 保留外部 POS 现有流程。 | 库存写入权需团队确认。新 Cashier POS 范围外。 |
| R16 | 部分完成：交易、概览、汇总、导入覆盖。 | 待聚合、最后成功业务日期和缺日语义。 |
| R17 | 完成：实际售罄与估算销售损失证据界面。 | 待实际事件、持续时间及需求估算；无数据时明确不可用。 |
| R18 | 完成：预测与不充分状态及目标 SKU 导航。 | 待真实预测和季节输入。 |
| R19 | 完成：可能替代、候选商品、样本天与倍率呈现。 | 待带时间库存／销量的原算法适配。 |
| R20 | 完成：可比期间和供货受限提示。 | 待长周期可比销量与供应证据。 |
| R21 | 完成：关联证据可打开并继续预填活动；示例复用原始组合算法。 | Live 商家交易及持久化反馈待接入。 |
| R22 | 完成：预填补货、原因及采购导航。 | 待 real demand、在途、报价和 MOQ。 |
| R23 | 部分完成：比价、议价与草稿。 | 待真实合约约束和报价有效性。 |
| R24 | 完成：方案调整、重算与版本化审批。 | 待持久化审批、版本重算事务。 |
| R25 | 部分完成：订单跟踪、接收界面及手动状态动作。 | 待按行正式收货与外部执行事件。 |
| R26 | 部分完成：草稿、人审、会话原文。 | 原模板已用于收货询问；待可靠的正式会话和授权外联。 |
| R27 | 部分完成：支付状态投影可读。 | 待人工登记服务与对账。外部支付延期。 |
| R28 | 完成：库存待办摘要、行动、通知及证据入口。 | 待真实后台监测、审批和结案。 |
| R29 | 完成：浏览器财务模拟与处置比较。 | 正式执行与对账依赖对应权威服务。 |
| R30 | 部分完成：已记录损失可进入库存报告；已有业务报告/导出界面。 | 待授权实际账、估值、审计与导出。 |
| R31 | 完成：图片管理、候选审阅和上传契约。 | 外部包图搜索与正式上传待接。 |
| R32 | 完成：三语界面与偏好保存。 | 后端动态内容与跨设备同步待接。 |
| R33 | 完成：正式、开发样本、旧版隔离。 | 待团队提供获准 staging 验收。 |
| R34 | 范围外。 | 原 Bakery 代码保留。 |
| R35 | 范围外于本轮。 | Mobile／离线体验另审；专用硬件保持范围外。 |

**本轮验证**：TypeScript、依赖边界检查及生产构建通过，单元及回归测试 485 通过、8 跳过（未连接外部 Postgres），Retail Playwright 17 项通过。浏览器验证了三语证据缺失状态、示例组合列表、异常收货无写入、POS history-only 与报废损失展示。未拦截的本地旧版首页为 200，Retail v1 session 为 404。正式 Retail 持久化与外部提供方仍待联合验收。

## 9. 2026-11-28 Proposal 业务规则复核

以 [中文企划书](企划书.md) 和 [英文 Proposal](proposal.md) 的 M1–M6、§7 算法为额外追溯依据。与 R01–R35 对照后的前端改动及保留项如下。范围与其他 35 项状态见 [英文交接](stockvia-backend-integration-handover.md#proposal-cross-check--2026-11-28-original-mvp)。

| 规则 | 关联要求 | 补齐后状态 |
| --- | --- | --- |
| 签约供应商不议价 | R03、R23、R26 | 正式比较页仅在明确非签约时允许拟稿；样本遵循同一规则。正式服务仍需逐次核验合约。 |
| 数字由代码计算，AI 负责解释及建议 | R17–R24、R28–R30 | 继续区分实际及估算。正式算法读取可信交易与库存，AI 独立生成解释。 |
| 补货考虑过期、安全库存、确认在途和包装规格 | R06、R22–R24 | 样本量化排除预计售出前就会过期的库存，不计草稿及没有新有效到达日期的逾期订单。正式页面消费服务返回的计算依据。Retail FEFO、数据权威及补货窗口待团队确认。 |
| WhatsApp 人工发送 | R26 | 已接原始订单及退货模板和 WhatsApp 链接函数。授权用户需核对号码，打开草稿后自行发送。无可用号码可复制，打开草稿不会更新订单或索赔。 |
| 已付、未付、月结及到期日 | R27 | 可在订单中显示服务记录。人工付款登记的正式入口和财务对账待接。 |
| 售罄、替代、长期下滑、预测、组合 | R17–R21 | 原算法保留供团队适配，组合函数已有前端样本复用。真实售罄需实际库存事件，零售窗口、门槛与节庆输入见交接。 |
| 权限、退货时限及实际接受量才入库 | R01、R02、R08–R12、R25 | 继续使用角色与能力检查；已提供的退货期限过后关闭对应草稿和建议。常规收货只提交实际接受量，异常复核稿不提交。正式授权、接受量过账和退货资格仍需服务端校验。 |

**追加验证**：486 项单元及回归测试通过，8 项跳过。19 项桌面浏览器契约测试通过，退货期限、议价、人工发信及部分收货的最终针对性复测 4 项通过。测试未打开 WhatsApp 或执行实际发送。本地 Retail v1 会话仍返回 404。
