# Stockvia 部署清单（2026-12-06）

给团队照着做的步骤。代码在 `app/`，环境变量的详细说明在 `app/README.md`。**部署要等用户说可以才做**（grilling-log Q48–Q53）。评审结果出来后，“部署前必须修”的项目会补进第 0 步。

## 0. 部署前

- [ ] 评审 subagent 列出的“部署前必须修”项目已修完，`npm run check` 全部通过。
- [ ] 用户同意开始 commit（`app/CLAUDE.md`：由用户决定何时开始 commit）。
- [ ] 仓库里没有店铺数据、密钥（`.env`、`*.csv`、聊天导出、`.data/` 都在 `.gitignore`）。

## 1. 要注册的账号（谁办、用来做什么）

| 服务 | 谁办 | 用途 | 没注册时系统怎么做 |
|---|---|---|---|
| Vercel（店铺项目用 Pro，USD 20/月；评委项目用 Hobby） | 团队 | 网站托管 | 不能上线 |
| Supabase（2 个免费项目：店铺、评委） | 团队 | 数据库 | 不能上线 |
| Telegram 机器人（找 @BotFather 建，免费） | 团队，用店名命名 | AI 跟供应商谈价 | 改成 WhatsApp 预填消息，店主自己发 |
| ILMU API 密钥 | 团队 | 读供应商回复、读食谱 | 店主自己输入价格 |
| Lalamove（充值钱包） | **店主本人** | 叫车 | 提示店主在 App 里自己叫车，然后点“已叫车” |
| Billplz（SSM、身份核实、银行账户，约 1–2 个工作日） | **店主本人** | 签收后自动付款给供应商 | 店主在银行 App 付款后点“已付款” |
| HitPay（SSM、身份核实） | **店主本人** | 顾客网上付款（快递、Lalamove，以及 Q57：自取单可选「现在网上付款」） | 只提供自取（柜台付款）和店里送货（到门收款） |
| EasyParcel（充值） | 店主本人 | 快递运费 | 不提供快递选项 |
| Tavily（免费，不用信用卡） | 团队 | 网上找节日食谱 | 用团队整理的 8 个食谱 |
| 地址定位 | 先测 Lalamove 能不能直接用地址（见 `research/2026-12-06-geocoder.md`） | Lalamove 报价 | Lalamove 只在有坐标时报价 |

## 2. 两个部署

推荐做法（需要用户确认）：

- **店铺项目**（`STOCKVIA_MODE=shop`）：真实店铺用。上线时先放示例数据，店主自己用“连接你的数据”向导接入真实数据，接入时示例数据一次删掉（工单 18）。
- **评委项目**：也用 shop 模式，加载示例店（`npm run migrate` 之后跑 `npm run sample-shop -- load-judges`）和一个演示用的店主账号，页面上一直显示“Sample data”。好处：不用再修旧演示版在 Vercel 上的沙盒同步问题（spec 里的 M2-demo 没有做成任务卡）；评委看到的就是真实店铺会用的同一套功能。
  - **评委项目另外设 `STOCKVIA_SAMPLE_ORDERS=1`**（2026-12-06 加，评审第 2 轮 I-2）：示例店可以下自取单和店里送货单，评委能走完“顾客下单 → Staff 留货”。店铺项目**不要**设。
  - 设了以后：每个商店页面都显示“样例商店：可以试着下单，但不会真的收款或发货”；网上付款一直关闭（就算接了 HitPay 也不开）。
  - 第一次打开 `/shop` 时，如果示例店还没有营业时间和送货区，系统自动给它设：每天 9am–9pm、一个覆盖所有邮编的送货区（RM 8）、每天两个送货时段。店主自己设过的不会被改。
  - 这些订单在数据库里标成样例单（`online_orders.sample`，迁移 0039）；以后切换到真实数据时，`remove_sample_data()` 会把它们连同订单行、顾客资料和留货一起删掉。
  - 2026-12-06 改（评审第 2 轮修复）：旧的 `npm run sample-shop -- load` 只导入商品和销售记录，没有供应商、库存品项、期初库存和聊天记录，所以评委看到的商店页是空的、补货单是“没有要买的”。现在用 `npm run sample-shop -- load-judges`：按店主自己的设置步骤导入整个示例店（供应商表、品项表、期初库存、全部 POS 收据、6 个供应商聊天、售价），写进环境变量指定的店铺数据库（有 `DATABASE_URL` 就写 Supabase，否则写 `STOCKVIA_DATA_DIR` 的 PGlite），所以也能直接写进评委项目的 Supabase。数据库里已有店铺自己的商品时会拒绝。**只在评委项目用，绝不用在真实店铺。**
  - 本地已验证（PGlite）：6 个供应商、6 个聊天、40,974 张收据；商店页有可下单商品，补货单有价格。Supabase 上还没跑过。
  - 2026-12-07 加（客人 app v3 评审第 1 轮，用户选方案 1）：`load-judges` 另外做两件事，让评委打开客人 app 就看到货架和食谱套装。
    - 按 catalogue 给每件商品写上分类（店主自己设过的不改），客人 app 按货架分组，模具和盒子归到「器具」那一侧。
    - 像示例店主一样，把最近两个节日的套装需要的材料加进品项表和期初库存（各 3 箱，用店主自己的设置步骤），再把材料齐全的套装全部上架：带 POS 键（柜台付款）、折扣 5%、预计 10 套。本地导入结果：4 个套装（圣诞 + 农历新年）。
    - 代价：评委项目里店主的「要买什么」清单会多出这些材料。`npm run simulate` 和一周故事不加套装（选项 `storefront` 只有 `load-judges` 打开）。
    - 2026-12-07 补（评审第 2 轮）：`storefront` 还写入示例店名「SMP-Bakeware Corner」、登记号和地址（都以 SMP- 开头）。**不写电话**：评委点「WhatsApp 问店里」时不会联系到真人。另外发布小票里最强的 1–2 个「常一起买」组合，组合里的两件商品都必须在商店页上。
    - 2026-12-07 补（用户决定）：界面上**不显示** `SMP-` 前缀（商品、供应商、材料名、句子里的名字、WhatsApp 预填消息都去掉），数据库里保留，切换到店铺自己的数据时仍靠它识别样例行。实现在 `app/src/app/sample-display.ts`，由 `app/src/app/store.ts` 套在店铺 store 上；登录、令牌、webhook 不经过它。改完要重启服务器才生效。
    - 2026-12-07 补（用户决定，清理旧版第一步）：两个项目都用 shop 模式，所以旧演示版（demo 模式）线上没人用。店铺模式下已去掉演示版留下的三处：Manage 里的 Integrations 标签（状态是写死的；旧网址跳到首页的 POS 导入）、补货/采购页的步骤条改成「补货 · 采购 · 待下单」（不再有「比价」「消息」）、订单页标题下的「今晚发出 · 跳过」计数。演示模式本身原样保留；整个删掉它是工单 `app/.scratch/real-shop/issues/22-remove-demo-mode.md`，**提交比赛以后再做**。
    - 2026-12-07 补（用户决定提前执行工单 22）：演示模式已整个删掉。`STOCKVIA_MODE` 可以继续设成 `shop`，也可以不设；设成别的值（包括 `demo`）服务器拒绝启动。没有 `SESSION_SECRET` 和 `COOKIE_SECRET` 也不能启动（本地开发也一样）。两个项目的环境变量都不用改。旧的「比价 / 需要你 / 谈判」页面已删除（`/owner/quotes/limits` 保留）。e2e 现在只测顾客商店，店主和店员的路径暂时没有 e2e。细节见工单的 Outcome 一节。

## 3. 环境变量

**必填（店铺项目）**

| 变量 | 说明 |
|---|---|
| `STOCKVIA_MODE` | `shop` |
| `SESSION_SECRET`、`COOKIE_SECRET` | 各至少 32 个随机字符，两个不能相同 |
| `DATABASE_URL` | Supabase 的 transaction pooler（端口 6543） |
| `MIGRATION_DATABASE_URL` | Supabase 的 session pooler（端口 5432），只给 `npm run migrate` 用 |
| `CRON_SECRET` | 至少 32 个随机字符（Vercel Cron 会自动带上） |
| `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT` | 用 `npm run push:keys` 生成；`VAPID_PRIVATE_KEY` 只设在 Production。店主和店员的提醒、客人的「备好了通知我」（Q56）共用这一组；不设的话客人页面不显示这个按钮 |
| `STOCKVIA_SHOP_NAME`、`STOCKVIA_SHOP_ADDRESS`、`STOCKVIA_SHOP_POSTCODE`、`STOCKVIA_SHOP_PHONE`（E.164）、`STOCKVIA_SHOP_LAT`、`STOCKVIA_SHOP_LNG`、`STOCKVIA_SHOP_URL` | 店铺资料。`STOCKVIA_SHOP_URL` 是店铺的 https 网址：线上（`next start`、Vercel）没有它就启动失败；本地 `next dev` 没有时用 `http://localhost:<PORT>` |
| `STOCKVIA_SAMPLE_ORDERS` | **只在评委项目**设成 `1`：示例店可以下单（见第 2 节）。店铺项目不设 |
| `STOCKVIA_QR_ORIGIN`（可选） | 柜台二维码指向的网址，默认等于 `STOCKVIA_SHOP_URL`。只有在 `STOCKVIA_SHOP_URL` 换成自己的域名之后才需要设，设成原来的 `https://xxx.vercel.app`（第 5 节 4a） |

**注册好对应服务后再填**

| 服务 | 变量 |
|---|---|
| Telegram | `TELEGRAM_BOT_TOKEN`、`TELEGRAM_BOT_USERNAME`、`TELEGRAM_WEBHOOK_SECRET` |
| ILMU | `ILMU_API_KEY`（可选 `ILMU_TEXT_MODEL`） |
| Lalamove | `LALAMOVE_API_KEY`、`LALAMOVE_API_SECRET`（`pk_test` 开头表示沙盒） |
| Billplz | `BILLPLZ_API_KEY`、`BILLPLZ_X_SIGNATURE_KEY`、`BILLPLZ_PAYMENT_ORDER_COLLECTION_ID`（可选 `BILLPLZ_SANDBOX=1`），以及 `SUPPLIER_BANK_KEY`（至少 32 字符，加密供应商银行资料） |
| HitPay | `HITPAY_API_KEY`、`HITPAY_WEBHOOK_SALT`（可选 `HITPAY_SANDBOX=1`、`HITPAY_CURRENCY`） |
| EasyParcel | `EASYPARCEL_CLIENT_ID`、`EASYPARCEL_CLIENT_SECRET`、`EASYPARCEL_REFRESH_TOKEN` |
| 地址定位 | `GOOGLE_MAPS_API_KEY`（暂定，见上） |
| 食谱搜索 | `TAVILY_API_KEY`（备用 `BRAVE_SEARCH_API_KEY`） |

## 4. 部署步骤

1. Vercel 新建项目，根目录设为 `app/`（`vercel.json` 在那里），区域设为新加坡 `sin1`。
2. Supabase 新建项目（新加坡 `ap-southeast-1`），在设置里**关掉 Data API**。
3. 在 Vercel 填好第 3 步的必填变量（只放 Production 环境）。
4. 在自己电脑上跑一次 `MIGRATION_DATABASE_URL=… npm run migrate`。
5. 部署。确认 `/api/heartbeat` 返回 204。
6. `npm run setup:owner -- --phone <店主电话> --name <名字>`，把临时密码交给店主，第一次登录会要求改密码。
7. 有 Telegram 密钥后：`npm run telegram:webhook -- --url https://<店铺网址>`。
8. HitPay、Billplz、Lalamove 的 webhook 地址按各自后台设置（`/api/hooks/hitpay`、`/api/hooks/billplz`、`/api/hooks/lalamove`）。
9. 设好外部的在线监测（每 5 分钟检查一次网址和 `/api/heartbeat`），出问题时通知两部队员的手机。
10. 每晚的加密备份：GitHub Actions 通过 session pooler 跑 `pg_dump`，用 `age` 公钥加密（spec「Backup」）。**这一项还没写成脚本。**

## 5. 交给店主那天（店主大约 30 分钟）

1. 店主在手机上打开网址，“添加到主屏幕”（iPhone 要 iOS 16.4 以上），在 App 里登录、改密码，打开早上提醒，发一次测试提醒。
2. 店主用一次性链接或 6 位数代码登记员工手机。
3. 店主自己用“连接你的数据”上传 POS 导出、商品表、期初库存、供应商聊天导出（团队不经手店铺数据，Q53）。
4. 店主把每家供应商的 Telegram 链接用 WhatsApp 发给他们。
4a. 打印柜台二维码（grilling-log Q59）。
    - 店主在 Shop 页点「打印柜台二维码」（即 `/shop/poster`），打印 A4 海报或 4 张小卡（手机可以存成 PDF 拿去打印店）。
    - 海报的付款那一行按打印时的设置写：HitPay 已开通时写「可网上付款，或取货时在柜台付款」，没开通时只写柜台付款。**开通或关掉网上付款后要重印。**
    - 二维码里是固定地址 `<店铺网址>/qr`，服务器把它转到商店，所以**先确认 `STOCKVIA_SHOP_URL` 是最终网址再打印**（Vercel 的 `xxx.vercel.app`）。只要这个 Vercel 项目还在，印出去的码就一直有效。
    - 以后如果把 `STOCKVIA_SHOP_URL` 改成店自己的域名，同时把 `STOCKVIA_QR_ORIGIN` 设成原来的 `https://xxx.vercel.app`：新印的码和已经贴出去的码就一样，也不会依赖要年年续费的域名。
    - 印好后用 iPhone 和 Android 相机各扫一次，在 1 米外确认能打开商店。
5. 店主回答节日问题：去年新年前几类货多卖了几倍。
6. 店主签同意书（使用数据、录屏、处理协议）。
7. 一起走一遍：上传销售 → 补货单 → 向供应商询价 → 看到报价 → 按 Yes。

## 6. 还没做或要人工核对的

- 隐私声明、条款、退换政策是草稿，要对照法规核对，马来文和中文要请母语者看过。
- 团队食谱库的份量没有对照公开食谱核对，也没附来源链接。
- 各快递“通常几天到”的表、手续费、冷藏费、FPX 门槛还没有店主可以编辑的画面。
- Lalamove webhook 签名、HitPay webhook 格式、Billplz 回调格式都没有用真实服务验证过。
- 每晚加密备份的 GitHub Actions 还没写；恢复演练还没做。
- 所有功能都只在 PGlite 上跑过，还没在真实 Supabase 上跑过。
