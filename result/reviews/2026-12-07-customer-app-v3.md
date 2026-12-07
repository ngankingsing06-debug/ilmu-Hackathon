# 评审：v3 客人点单 app（冠军标准）

对象：v3 客人点单 app（`app/src/app/shop/`、`app/src/ui/shop/`、`app/src/ui/locale-shop.ts`、`app/src/packages/customer-shop/`），未提交的工作区改动。
对照：`pic/v3-customer/01–03`、grilling-log Q55、ADR-0011、`stockvia-real-shop-spec.md`「Customers」「Customer shop」、工单 `app/.scratch/real-shop/issues/11-customer-shop.md`、`track-card.md`、`DESIGN.md`、`GLOSSARY.md`。
截图：`pic/reviews/2026-12-07-customer-app-v3-r<N>/`。

---

## 第 1 轮（2026-12-07，全新只读评审子代理）

**结论：不通过，估分 69/100**（可用产品 28/40，现实用处 21/30，创意 14/20，演示 6/10）。四项都低于 80%，且有 important 问题。

### 本轮的环境问题（会话 A 的失误，不是被评代码的问题）

3994 测试服务是用 Git Bash 启动的，`.env.local` 里 `STOCKVIA_DATA_DIR` 的反斜杠被 shell 吃掉，变成了相对路径，服务开了一个新的空库，而不是导入了示例店的库。结果首页显示 "0 products"，带商品的主流程（套装、货架、尺寸、购物车、结账、取货码）这一轮只能靠读代码判断，标为「未验证」。`npm run check` 在副本里有 2 个文件失败，原因也是副本缺文件（`vercel.json` 和 `../data/sample-shop/catalogue.csv`），不是代码问题：typecheck 和 depcruise 都通过，1518 个测试通过。`npm run simulate` 通过（只覆盖店铺那一侧）。

### 评分

| 项 | 分 | 主要依据 | 主要扣分 |
|---|---|---|---|
| 可用产品 40 | 28 | typecheck、depcruise 通过；空店状态在 EN、中文、BM 下都正常；不存在的商品返回 404；奇怪的搜索输入被正确转义（亲测） | 主流程未验证 -6；客人路径没有 e2e -2；结账页在 try 外读 localStorage -2（未验证）；关门后首页仍写「今天可取」-1；404 页是店主后台样式 -1（亲测） |
| 现实用处 30 | 21 | 套装可取消勾选家里已有的、取货码、柜台付款、三种语言、PDPA 声明 | 「加到主屏幕」打开店主登录页 -3（亲测）；占位提示里的 "8-inch tin" 搜不到 -2；搜不到只能打电话 -1；食谱没有难度 -1；页脚和条款对送货的说法矛盾 -1；点击区域 <48px -1 |
| 创意 20 | 14 | 食谱套装加「我家有这个」，加真实小票算出的「常一起买」 | 没做线上 prior-art 核查，新颖度上限 7；演示亮点只能推断 |
| 演示 10 | 6 | 有 `STOCKVIA_SAMPLE_ORDERS` 样例下单开关 | 本轮演示环境打开是空店；客人路径没有录屏或 e2e；每页 title 都是 "Stockvia" |

### Standards（不和 Spec 合并）

硬违反：
1. DESIGN.md §4/§8 要求点击区域 ≥48px：`v3.css` 中的语言按钮 40、返回键 44、`.shop-add` 44、`.sm` 44、分段控件 44、chips 44、步进器 40、`.shop-plain` 40；页脚链接 15px 高。
2. DESIGN §3 要求字号 ≥12px：购物车角标 11px（`v3.css:135`）。
3. GLOSSARY 的 Festival Kit 条目说不要叫 "recipe"，新代码用了 `/shop/recipes` 和 "recipe kit"，而 Q55 是用户原话说 recipes。**需要用户决定。**

需要判断：间距和圆角不合 4 倍数和 16px 规范；一屏多个黑色主按钮；13px 正文；`checkout.tsx:77` 用 eslint-disable 注释关掉 exhaustive-deps，同时用 ref 改受控 checkbox（agent-environment-design §5.3 的「注释逃逸口」）。

坏味道（判断）：订单步骤计算重复（`my-order-online.tsx` 与 `order-steps.ts`）；「Added to your cart」提示写了 3 遍；节日名两张表；`today.ts` 重写时区；`detail(key: string)` 应是 `StepKey`；`checkout.tsx` 的 `mode`/`kind` 能组成无效状态；`locale.ts` 被 4 件无关的事修改。

读代码发现的正确性问题：`checkout.tsx` 在 try 外访问 `localStorage`；「1 items match」没有单数；`photoUrl` 的正则放过 `//evil.example/x.png`；尺寸单位没翻译；电话框 maxLength 20、服务端允许 30。服务端重新计价（✓）。

### Spec

缺失或部分完成：
1. **「加到主屏幕」打开店主登录页**（important，亲测）：manifest 的 `start_url` 和 `scope` 都是 `/`，而 `/` 跳到 `/sign-in/owner`。
2. 食谱没有难度（设计 01）。
3. 搜不到时没有「把留言转给店长」（设计 02）。
4. 货架没有子分类 chips（nit）；按重量选只做了一部分（nit）。
5. 「记住名字和电话」默认不勾，设计是「第一次填，之后记住」。**需要用户确认。**

范围外：`translate()` 加千分位，影响所有页面；`share.ts` 改了金额格式；购物车里套装行的加减按钮。

做法不对：搜索把整个输入当一个子串（`page.tsx:30`），"8-inch tin" 搜不到 "Round cake tin 8 in"；首页取货时间只看今天营不营业、不看现在几点（结账页的 `pickupHold` 是对的）；订单号字号比取货码小（spec 要求大字）。

核对符合：服务端重新计价；付款方式符合 ADR-0011；取货码只在等待中或配送中显示；缺货的处理。

### 差距清单（按影响排序）

| # | 级别 | 差距 | 改法 |
|---|---|---|---|
| 1 | important | 演示环境是空店 | 用 PowerShell 或正斜杠设置 `STOCKVIA_DATA_DIR` 重启；启动后检查 `/shop` 商品数 |
| 2 | important | 客人主流程没有 e2e | `e2e/customer-shop.spec.ts`，390×844 走完首页→套装→单品→购物车→自取下单→取货码 |
| 3 | important | 「加到主屏幕」打开店主登录页 | `/shop` 用自己的 manifest（`start_url`、`scope` 都是 `/shop`，店名，黑白配色） |
| 4 | important | 客人 404 是店主后台样式 | `app/shop/not-found.tsx`，用 ShopFrame，按钮去逛商店 |
| 5 | important | 搜索搜不到自己举的例子 | 分词后逐词 AND 匹配，统一 inch/in/"；加单元测试 |
| 6 | important | localStorage 不在 try 里 | 读写都包进 try/catch；加会抛错的 storage stub 测试 |
| 7 | important | 点击区域 <48px | `v3.css` 统一 `min-height:48px`；页脚链接加 padding |
| 8 | important | 关门后首页取货时间写错 | 首页改用和结账页同一个 `pickupHold`；加 21:30 的测试 |
| 9 | nit | 食谱难度 | `ShopKit` 加难度字段 |
| 10 | nit | 搜不到时转给店长 | wa.me 链接预填搜索词 |
| 11 | nit | GLOSSARY 和 recipe 冲突 | 用户决定 |
| 12 | nit | 长搜索词撑出屏幕 | `overflow-wrap:anywhere` |
| 13 | nit | 每页 title 都是 Stockvia | `generateMetadata`：店名 · 页名 |
| 14 | nit | 页脚说门口付款、条款说暂不送货 | 没有配送区时页脚只写柜台付款 |
| 15 | nit | 购物车步进器连点只加 1，「+」不按库存封顶 | 提交增量，按 `most` 封顶 |
| 16 | nit | 其余 | 子分类 chips、订单号字号、电话长度统一、`photoUrl` 正则、尺寸单位翻译、重复代码 |

截图（`pic/reviews/2026-12-07-customer-app-v3-r1/`）：`en-home.png`（空店，环境问题证据）、`zh-recipes.png`、`ms-cart.png`、`en-checkout.png`、`en-order.png`、`en-product-missing.png`（404 是店主样式）、`en-search-odd.png`（长搜索词溢出）、`en-root.png`（`/` 跳到店主登录）。

评审子代理的完整原始报告和测试脚本在会话 scratchpad（`review-r1\`），不入仓库。

### 第 1 轮之后的修复（会话 A）

| 差距 # | 改了什么 | 怎么验证 |
|---|---|---|
| 1 | 3994 用 PowerShell / 正斜杠路径重建，Next 自己读 `.env.local`；导入后检查商品数 | 首页显示套装和货架 |
| 1（数据） | 用户选方案 1：`load-judges` 写入商品分类，并像示例店主那样补库存、上架最近两个节日的套装（`shop-story.ts` 的 `festivalKits` 选项，只有 `load-judges` 打开） | `judges-shop.test.ts` 新增 2 个用例；本地导入得到 4 个套装 |
| 2 | 新增 `e2e/customer-shop.spec.ts` + `playwright.shop.config.ts`（390×844，对着已在跑的 shop 模式服务）：套装取消一项 → 搜 "8-inch tin" → 加单品 → 购物车两行 → 自取下单 → 取货码；404；manifest；全部页面点击区域 ≥48px | 4 个全过 |
| 3 | `/shop` 有自己的 manifest（`start_url`、`scope` 都是 `/shop`，店名，白色）；根 manifest 从文件约定改为 `metadata.manifest`（文件约定会盖掉子路由的配置），文件移到 `public/` | `ui/shop/manifest.test.ts`、e2e |
| 4 | `app/shop/not-found.tsx`：客人框架、「去逛商店」，没有店主按钮 | e2e |
| 5 | `ui/shop/search.ts`：分词逐词匹配，尺寸写法统一，复数找单数；搜不到时给 WhatsApp 问店里（预填当前语言的句子） | `search.test.ts` 6 个用例 |
| 6 | `phoneStorage()`：拿不到 localStorage 时返回 null，记住/忘记都接受 null；「记住」改在提交时做，去掉 eslint-disable 注释 | `remember.test.ts` 新用例 |
| 7 | v3.css 所有点击区域 ≥48px，购物车角标 12px | e2e 逐页量高度 |
| 8 | 首页取货时间用数据库的 `online_pickup_hold`（和结账页同一规则） | `today.test.ts` |
| 12、14、16 | 长搜索词换行；没开送货时页脚只写柜台付款；`photoUrl` 拒绝 `//`；电话长度 30；「1 item matches」单数；layout 标题用店名 | typecheck、页面检查 |

未改（nit，留给后续轮次或用户决定）：食谱难度（需要数据字段）、GLOSSARY 和 recipe 的用词冲突、「记住名字和电话」默认勾不勾、购物车步进器连点、子分类 chips、按重量选、尺寸单位翻译、重复代码的整理。

---

## 第 2 轮（2026-12-07，全新只读评审子代理）

**结论：不通过，估分 77/100**（可用产品 32/40，现实用处 23/30，创意 15/20，演示 7/10）。四项都没超过 80%，还有 7 个 important。

### 测试记录（评审亲手跑）

- `npm run check`（副本）：typecheck、depcruise 通过；1562 个测试通过，4 个 30 秒超时，都是店主端测试（`shift-report`、`push-and-jobs`），加长超时、串行重跑后 12/12 通过。
- `npm run simulate`：通过，里面有客人自取单 → Staff 留货。
- 客人端 e2e：仓库版本 4/4 通过。副本里的 spec 是旧的（写死的电话号码已被占用），所以在副本里失败 1 个，属于环境问题。
- 在 3994 上手动走完：首页、两个节日共 4 个套装、套装取消勾选（62.90 → 50.60）、两侧货架、尺寸、搜索、一个购物车、自取单 SV-1075（取货码 1774）、三种语言、Staff 能看到订单。
- 破坏性测试：空购物车、篡改数量、同一电话第二单、双标签页、屏蔽 storage 加慢网、返回键，都没有崩。

### 第 1 轮问题复核

已修：空店、e2e、manifest、storage、关门后取货时间、英文搜索例子。修了一半：404（`/shop/xyz` 还是店主样式）、点击区域（购物车和结账页漏了）。没修：购物车步进器。

### Standards

- 硬违反：
  - 点击区域 <48px：购物车「change」16px、结账页「记住」36px、隐私链接 34px、单选框 22px；
  - 间距不是 4 的倍数、卡片圆角 18px，DESIGN 规定 16px；
  - 琥珀色用在了已取消和「即将开放」上，DESIGN 规定只用于 Needs Inspection。
- 判断级：`p/[id]` 里有一条 eslint-disable 注释，这是用文字说明的例外；一屏有多个黑色主按钮。
- 坏味道：`FESTIVAL_NAMES` 重复且丢了类型；`rm()` 有 4 份；尺寸词表 2 份且已经不一致；`detail(key: string)`；字典文件按评审轮次命名。

### Spec

- 缺失：
  - Q55 的柜台 QR；
  - 中文和 BM 搜索 0 结果；
  - 购物车数量超过每单上限，到下单时才报错；
  - 食谱难度、形状筛选；
  - 「记住」默认不勾，等用户决定。
- 做法不对：
  - 搜索把货架名也做子串匹配；
  - 没有匹配的路径走的是根 404；
  - 结账页套装名没翻译；
  - 货架页的搜索提交到首页。

### 差距清单

| # | 级别 | 差距 | 改法 |
|---|---|---|---|
| 1 | important | 中文和 BM 搜索 0 结果 | 同义词表加通用名；测试 |
| 2 | important | `/shop/xyz` 是店主 404 | `app/shop/[...missing]/page.tsx` 调用 `notFound()` |
| 3 | important | 购物车 + 号不封顶 | 按每单上限封顶、禁用 +、提前提示 |
| 4 | important | 示例店没有店名、地址、电话 | `load-judges` 写入商家资料 |
| 5 | important | 演示里看不到「常一起买」 | `load-judges` 发布 1–2 个组合 |
| 6 | important | 购物车和结账页点击区域 <48px | 补样式；e2e 覆盖有商品的购物车和结账页 |
| 7 | important | 柜台 QR 缺失 | 生成 `/shop` 的 QR 和三种语言的海报 |
| 8–16 | nit | 双击加两次、付款圆点错位、送货页残留报错、套装名翻译和 Staff 分组、SMP 前缀、难度和筛选、e2e 的 IP 限制、两个慢测试、间距、圆角、琥珀色和重复代码 | 见评审原文 |

截图（`pic/reviews/2026-12-07-customer-app-v3-r2/`）：
- `zh-search-placeholder-example.png`（中文搜「面粉」0 结果）
- `zh-404.png`（店主样式 404）
- `edge-checkout-huge.png`（数量超过上限，付款圆点错位）
- `en-home.png`
- `en-kit-unticked.png`
- `en-order.png`
- `staff-online.png`（套装被拆成单品）
- `en-search-none.png`

### 第 2 轮之后的修复（会话 A）

| 差距 # | 改了什么 | 怎么验证 |
|---|---|---|
| 1 | `ui/shop/search.ts`：一张中文和马来文常用词对照表（面粉 / tepung → flour，8 寸 / 8 inci → 8in 等，长词优先）；按整词匹配，pan 不会命中 pandan | `search.test.ts` 9 个用例；e2e 测「面粉」「8 寸模」「tepung」「loyang 8 inci」 |
| 2 | `app/shop/[...missing]/page.tsx` 调用 `notFound()`，任何没有匹配的 /shop 路径都显示客人 404（状态码 404） | e2e 测 3 个路径 |
| 3 | `capCart` 和 `lineMost`：购物车的每次写入都封顶到每单上限（店主设的上限，最多 20；套装 20）；购物车 + 号到上限变灰，写「一单最多 n 件」 | `cart.test.ts` |
| 4、5 | `load-judges` 的 `storefront` 选项（原来叫 `festivalKits`）：写入示例店名和地址（SMP- 开头；**不写电话**，免得演示时拨到真人号码），上架套装，并发布小票里最强、两件都在页上的「常一起买」组合 | `judges-shop.test.ts` 4/4；本地导入：4 个套装、1 个组合 |
| 6 | 购物车「change」、结账页「记住」、隐私链接、商品页的组合链接都 ≥48px；e2e 先往购物车加东西，再量结账页和搜不到的页面 | e2e |
| 8 | `PendingButton`：「加入」和「加入套装」提交期间禁用 | typecheck |
| 9 | 付款卡片的圆点和文字排在同一行 | 页面检查 |
| 10 | 结账页的报错只在提交时那种取货方式下显示 | typecheck |
| 11（一半） | 结账页的套装名跟着语言翻译 | typecheck |
| 14 | e2e 每个测试用不同的 x-real-ip | e2e 5/5 |
| 16（一半） | v3.css 的圆角改成 16px，间距调到 4 的倍数；已取消、即将开放这类提示从琥珀色改成黑白描边（`notice`） | `tokens.test.ts` |

还没做：
- #7 柜台 QR：要新增依赖或自己写 QR 编码，还要先出海报设计稿，所以等用户决定；
- 「记住」默认勾不勾：等用户决定；
- nit：Staff 订单里按套装分组（Staff 页面不归我管）、SMP 前缀、食谱难度、形状筛选、重复代码整理。

## 评审规则改变（2026-12-07 用户）

用户：「现在评审只用两轮，focus on 找出有错误的地方然后进行修改」。所以 v3 不派第 3 轮：把第 2 轮列出、还没处理的问题逐条看一遍，是错误的就修。

| 问题 | 结论 | 处理 |
|---|---|---|
| 尺寸词表 2 份且已不一致 | **错误**：货架认得「m」（米），搜索不认得，搜「ribbon 10m」找不到「Satin ribbon 10 m」 | `search.ts` 改用 `variants.ts` 导出的单位表（`SIZE_UNIT_WORDS`、`unitLabel`），只另加客人会打的「寸」「inci」；`search.test.ts` 加用例 |
| 「记住」默认勾不勾 | 用户决定（grilling-log Q58）：默认不勾 | 代码本来就是默认不勾，没改 |
| #7 柜台 QR | 用户决定（Q59）：用 `uqr`，码里放固定地址 `/qr` | 已做：`/qr`（307 转到 `/shop`，不缓存），`/shop/poster`（A4 海报和 4 张小卡），设计稿 `pic/v3-customer/04-counter-qr.png`，评估 `research/2026-12-07-qr-library.md`；另起评审，见 `2026-12-07-counter-qr.md` |
| `FESTIVAL_NAMES` 重复 | 不是错误：两份内容一样；B 的包没有导出它，我不能改 B 的包 | 不改 |
| `rm()` 多份 | 不是错误：只有 `customer-shop/lib/share.ts` 一份是我的，其他在 B 的范围 | 不改 |
| 货架页搜索提交到首页 | 不是错误：首页搜索覆盖所有货架，结果正确 | 不改 |
| Staff 订单按套装分组、SMP 前缀、食谱难度、形状筛选 | 不是错误，属于功能增强；Staff 页面归 B | 不改 |
