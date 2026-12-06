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
| HitPay（SSM、身份核实） | **店主本人** | 顾客网上付款 | 只提供自取（柜台付款）和店里送货（到门收款） |
| EasyParcel（充值） | 店主本人 | 快递运费 | 不提供快递选项 |
| Tavily（免费，不用信用卡） | 团队 | 网上找节日食谱 | 用团队整理的 8 个食谱 |
| 地址定位 | 先测 Lalamove 能不能直接用地址（见 `research/2026-12-06-geocoder.md`） | Lalamove 报价 | Lalamove 只在有坐标时报价 |

## 2. 两个部署

推荐做法（需要用户确认）：

- **店铺项目**（`STOCKVIA_MODE=shop`）：真实店铺用。上线时先放示例数据，店主自己用“连接你的数据”向导接入真实数据，接入时示例数据一次删掉（工单 18）。
- **评委项目**：也用 shop 模式，加载示例店（`npm run sample-shop -- load`）和一个演示用的店主账号，页面上一直显示“Sample data”。好处：不用再修旧演示版在 Vercel 上的沙盒同步问题（spec 里的 M2-demo 没有做成任务卡）；评委看到的就是真实店铺会用的同一套功能。

## 3. 环境变量

**必填（店铺项目）**

| 变量 | 说明 |
|---|---|
| `STOCKVIA_MODE` | `shop` |
| `SESSION_SECRET`、`COOKIE_SECRET` | 各至少 32 个随机字符，两个不能相同 |
| `DATABASE_URL` | Supabase 的 transaction pooler（端口 6543） |
| `MIGRATION_DATABASE_URL` | Supabase 的 session pooler（端口 5432），只给 `npm run migrate` 用 |
| `CRON_SECRET` | 至少 32 个随机字符（Vercel Cron 会自动带上） |
| `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT` | 用 `npm run push:keys` 生成；`VAPID_PRIVATE_KEY` 只设在 Production |
| `STOCKVIA_SHOP_NAME`、`STOCKVIA_SHOP_ADDRESS`、`STOCKVIA_SHOP_POSTCODE`、`STOCKVIA_SHOP_PHONE`（E.164）、`STOCKVIA_SHOP_LAT`、`STOCKVIA_SHOP_LNG`、`STOCKVIA_SHOP_URL` | 店铺资料 |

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
