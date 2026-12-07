# 评审：电脑版连接 POS 的设计稿 8b（2026-12-07）

- 设计稿：`pic/stockvia-shop-8b-pos-connect-desktop.png`，HTML 为 `result/prototypes/customer-shop/pos-connect-desktop.html`
- 手机版：`pic/stockvia-shop-8-pos-connect.png`（`pos-connect.html`）
- 规则：最多 2 轮，以找错为主（用户 2026-12-07）
- v1 已归档到 `pic/archive-pos-connect-v1/`

## 第 1 轮（只读子代理，原文如下）

截图：`pic/reviews/2026-12-07-pos-connect-desktop-r1/`（v1 的裁图）

本步使用：G/engineering/code-review，用作只读的设计评审。我没有改动、新建或删除任何文件，也没有截图：两张 PNG 都是直接打开看的，HTML 是逐行读的，因为 PNG 和 HTML 内容一致，就没有另外渲染。

# 第 1 轮评审：电脑版连接 POS 的设计稿（`pic/stockvia-shop-8b-pos-connect-desktop.png`）

**结论：不通过。** 估分 69/100（模型估计，不是评委的分），有 4 项低于 80% 的门槛，还有 12 个重要问题没解决。

## A. 设计稿写了、但后端没做或做法不同的地方

1. **D2 右侧"Check it"面板：Undo 没说清后果** — 重要
   - **问题：** 设计稿只写了"Undo this import until Tue 8 Dec, 10:05 am"加一个 Undo 按钮。后端的 undo 会撤掉首次导入，**以及之后所有从 POS 进来的销售**，然后断开 Loyverse；样本数据也不会恢复。
   - **证据：** `pos-sync/index.ts:85`、`:306-320`（最后 `this.disconnect()`），恢复样本数据的代码一处都没有。手机版 39 写清了这些（`pos-connect.html:186`）。
   - **修法：** 按钮旁加一行说明："Undo removes the 806 imported receipts and every sale since, and disconnects Loyverse. The sample data stays removed." 点击后弹窗确认，并写出要删掉的收据数。

2. **D2 左侧面板："Replace the key"和"Paste a new key"后端没有对应功能** — 重要
   - **问题：** 已连接时 `connect()` 会直接报错 "A POS is already connected: disconnect it first"（`pos-sync/index.ts:241`），也没有 replaceKey 之类的函数。如果用"先断开、再连接"代替，会新建一行连接：`first_imported_at` 为空，每小时检查会返回 not-connected（`:202`），`synced_until` 丢失，要重新预览、重新导入，Undo 窗口也重新开始。
   - **影响：** 设计稿那句"sales since come in once the new key works"，现在的后端做不到。
   - **修法：** 后端加 `replaceKey(key)`，保留同一行（store_id、synced_until），检查新 key 能看到同一个 store_id，然后清掉 refusals 和 state。设计稿再补一帧：新 key 属于另一个账号时显示 "That key is for another Loyverse account"。

3. **D2 时间线自相矛盾** — 重要（评委一眼就能看出来）
   - "Last check 10:00 am" 早于首次导入 10:05：Undo 截止 8 Dec 10:05，倒推导入时间是 7 Dec 10:05。可是 `importFirst` 会调用 `checked()`，把 last_check_at 设为导入那一刻（`:274`、`:179`）；10:00 那次每小时检查在导入之前，返回 not-connected，不会更新时间（`:202`）。所以这里应显示 10:05。
   - "Since then 52 receipts, 1 refund" 出现在导入后 36 分钟内。按 31 天 806 张算，这家店一天大约 26 张收据。这个数字来自手机版 40 的 "(2 days)" 和 "Wed 9 Dec"（`pos-connect.html:261,272`），被搬进了 7 Dec 的画面。
   - 故障面板写"No answer at 11:00 am"，而画面上的时间在 10:41 到 11:00 之间，等于在说未来。
   - **修法：** D2 统一成一个时刻。比如定在 7 Dec 10:45：Last check 10:05 am，Since then 3 receipts，故障面板另放一帧（见第 9 条）。

4. **D1 中间面板："1 counter"后端拿不到** — 一般
   - `stores()` 只读取 id 和 name（`loyverse.ts:93-101`），没有读收银机（pos_devices）。手机版 38 和 43b 也有同样问题。
   - **修法：** 删掉 "· 1 counter"，或者后端加 `GET /pos_devices`。

5. **D1 说明卡第 3 条和面板 B 标题："before anything is saved"不对** — 一般
   - 点 "Check the key" 时，连接已经写进数据库，key 也加密保存了（`pos-sync/index.ts:249-252`）。真正还没保存的只是销售数据。
   - **修法：** 改成 "before any sale is saved"。

6. **D2 的 "Last check · nothing missed" 状态里没有对应数据** — 一般
   - `PosStatus` 没有"上次检查补到了几张"这个字段（`:28-50`）；事件日志只在收据数大于 0 时才记一笔（`screens/lib/pos.ts:37`）。
   - **修法：** 在 pos_connections 上加 `last_check_found`，或者文案改成只写时间。

7. **D2 的单笔测试（"Arrived 10:07:21 / Butter 250 g / rung up 10:07:14 / Cancelled 10:08:03"）后端拿不到数据** — 重要
   - 现在没有任何接口能返回"最近进来的那张收据：商品、收银时间、到达时间、作废时间"。`status()` 只有计数；日志里的原因只是 "Sales from Loyverse (N lines)"（`pos.ts:38`）。
   - **修法：** 加 `latestReceipts(n)`，返回 receipt、商品、soldAt、导入时间、作废时间。

8. **作废记录"40 秒后到达"——未验证** — 重要（Demo 的关键时刻）
   - 作废之后 Loyverse 会不会触发 `receipts.update` 通知，调研里标的是推断 [I]，不是事实（`research/2026-12-06-pos-connectors.md:85`）。如果不触发，作废最多要等到下一次每小时检查才出现。
   - **修法：** 用免费 Loyverse 账号实测一次；测之前把文案改成 "Cancelled: shows within a minute, or at the next hourly check"。

## B. 每小时检查和铃铛

9. **D2 同一画面里既是"Connected"又是"Trying again"** — 重要（Demo 清晰度）
   - 说明卡写 "Trouble replaces the green line"，可画面上两样同时出现，状态说明混进了产品画面。
   - **修法：** D2 只保留正常状态。另加 D3，分三格：Trying again / Access removed / disconnected，每格只显示真实会出现的那一行。

10. **"Trying again"没写下次什么时候试；手机版 43 写的间隔是错的** — 重要（跨设计）
    - 后端只有每小时一次的 cron（`vercel.json`，`0 * * * *`）。重试就是下一次每小时检查，或者恰好来了一条销售通知。手机版 43 写 "trying every 10 minutes"、"Refused at 11:00 and 11:10"（`pos-connect.html:409,414`），对不上。
    - 电脑版只写了 "trying again"，没写下次时间。按现有 cron，第二次被拒最早也要过约 1 小时。
    - **修法：** 电脑版写 "next check 12:00 pm"，手机版 43 改成 11:00 和 12:00。
    - "3 小时上铃铛"和"拒绝两次才算 Access removed"与后端一致（`:23`、`:25`、`:186-197`；`workspace.ts:237-241`）。

11. **每小时 cron 依赖 Vercel Pro；demo 项目会出问题** — 重要（后端，但影响 "checked every hour too" 这句话）
    - 规格书说店铺项目用 Pro 是一项"待用户决定"（`stockvia-real-shop-spec.md:274`）。在 Hobby 上 cron 每天最多一次。
    - 未验证（凭记忆）：Hobby 项目如果 cron 比每天一次更频繁，会直接部署失败。demo 和店铺两个项目用的是同一份 `vercel.json`（spec `:237`）。
    - `api/jobs/pos/route.ts:15` 写的是 `(await shopPos())!.sync()`，而 demo 里 `shopPos()` 返回 null（`store.ts:56-59`）。cron 在 demo 项目上一跑就会报 TypeError，返回 500。
    - **修法：** 在 jobs/pos 路由里，shopPos 为 null 时返回 204；确认 Pro 套餐，或者把 cron 只放在店铺项目上。

## C. 真实店主在电脑上会遇到、但没设计的状态

12. **同一账号有两家店** — 重要
    - 这时 `connect()` 返回 `{kind:"stores"}`（`:248`），手机版 43b 有选店画面，电脑版没有。
    - **修法：** 面板 A 在显示 "Accepted" 之前，放一组选店按钮，每家店带收据数。

13. **连接过程中出错** — 重要。电脑版一个都没设计，手机版 43b 只有第一种：
    - key 被拒（`:244`）。key 被截短是最常见的错误，需要"Paste again"。
    - 连接时 Loyverse 无响应（`:245`）。
    - 预览时失败（`everything()` 在 `:150-151` 抛错）。
    - 收据超过 200 页（`loyverse.ts:88`）。
    - **修法：** 在面板 A 和 B 里各放一张琥珀色卡片，配后端原文和 "Try again"。

14. **key 已保存、但还没导入** — 重要
    - 店主检查完 key 就关掉标签页的话：连接已存在，每小时检查什么也不做，铃铛还会继续报 "Today's POS export is missing"（`workspace.ts:239,244`）。
    - **修法：** Connections 页面的 POS 行显示 "Loyverse: key checked, not imported yet · Finish ›"。

15. **销售通知关闭或没加上** — 重要
    - 没有 https 地址时 `notifyUrl` 为 null（`screens/shop.ts:214-220`）；`addSaleNotification` 失败也被静默忽略（`pos-sync/index.ts:275-277`）。这时状态应显示 "Sale notification: Off · sales come in at the hourly check"，单笔测试也不会在几秒内出结果。
    - 手机版 43b 有 "Nothing yet from the counter / Check now"，电脑版没有。
    - **修法：** 加 Off 这一行，加 "Add the notification again" 按钮，单笔测试加超过 10 分钟没到的状态和 "Check now" 按钮（`sync()` 已经有了）。

16. **断开后、Undo 后、24 小时 Undo 过期后的页面都没设计** — 重要
    - Undo 一般会在 24 小时后自动消失（`status()` 在 `:229` 把 firstImport 置为 null），但这三种情况下的 Connections 页面都没画。
    - Undo 之后，样本数据删了、销售也删了，店里一条数据都没有，页面上什么都不说。
    - **修法：** 画 "Loyverse disconnected on … · sales kept / sales removed · Connect again"。

17. **EasyStore / Shopify 标着 "later"，没有任何出路** — 重要
    - 它们放在 "Sales come in by themselves" 分组下，看起来能点，却没有下一步。规格书说在连接器做好之前，这些店和其他店一样每天上传（`stockvia-real-shop-spec.md:88`）。
    - 手机版 36 和 36b 写的是 "sign in"，与电脑版不一致。
    - **修法：** 改成 "Daily upload for now (direct link later)"，点了进入 41 号屏的上传面板；手机版 36 和 36b 也改成一致。

18. **StoreHub、Qashier 等品牌：中间和右侧面板没画** — 重要
    - 说明卡说"middle panel changes"，可是没有一帧。
    - 现在的 Manage 页面里，CSV 上传挂在 Integrations 下（`workspace.ts:246` 链到 `view=integrations`），而这里放在 Connections 下。现在两个入口并存。
    - **修法：** 画一帧 StoreHub：中间放步骤加 counter 链接，右侧放第一个文件的预览；并说清 Integrations 和 Connections 各管什么。

## D. 电脑版比手机版更难用的地方

19. **样本数据删除被弱化了，又紧挨着 "Undo for 24 hours"** — 重要
    - 手机版 38 用琥珀色卡片列出要删的全部内容：163 个商品、40,974 张收据、6 个 Suppliers、27 个价格、2 张订单、14 行日志。电脑版只剩一行默认勾选的复选框，后面跟着 "(163 products, 40,974 receipts…)"。下面一行又写 "Undo for 24 hours"，读起来像什么都能撤回。后端要求必须勾选（`pos.ts:58`），而且删了恢复不了。
    - **修法：** 复选框做成琥珀色卡片，把清单写全，再加一句 "Undo does not bring it back"。

20. **导入后没有下一步** — 重要
    - 进度条 1→4 只出现在 D1；D2 没有进度条，也没有手机版 39 那张 "2 Items you reorder, today's count" 卡片。手机版 40 里的 "Sun 13 Dec first stock comparison" 和 "Stock: count 7 Dec + deliveries − sales" 两行也去掉了。在电脑上做完第 1 步，引导就断了。
    - 补充：第 2 步要用的 Loyverse 库存数，`loyverse.ts` 里没有调用 `/inventory`。不过 PosFeed 接口以外的代码我没查。
    - **修法：** D2 顶部加进度条（第 1 步完成），加 "Next: today's count ›" 卡片，再把两行库存信息补回来。

21. **D2 的 Disconnect 只是一个下划线链接，没有说明** — 重要
    - 后端断开会删掉 key 和销售通知，已导入的销售保留（`:323-330`）。手机版 40 有说明，还提醒去 Loyverse 里删 key（`pos-connect.html:281`）。
    - Disconnect 和 Undo 同时出现，一个保留销售、一个删除销售，却没有任何区分。
    - **修法：** 加一行 "Sales already in stay. Also delete the key in Loyverse → Access Tokens"；配确认弹窗，在弹窗里写清两者的区别。

22. **按钮层级不对** — 一般
    - "Check the key" 是那一刻唯一要点的操作，却用了次要样式。
    - 检查之前的样子没画：面板 B 是空的，Import 是灰的。说明卡说 "Import stays disabled"，但没有画面。
    - **修法：** 检查前用主按钮样式，加一帧 "before check"。

## E. 文案和数字与手机版、调研对不上（都是一般）

23. 用 key 连接时，"Refused twice" 写成 "Access removed"。手机版 43 对 key 的写法是 "Key stopped working"（`pos-connect.html:416`）；后端原文是 "Loyverse refused the key: it was deleted, or Stockvia was removed"（`loyverse.ts:64`）。统一一种说法。

24. "on your bell" 对 "in Needs you"（手机版 43）。两边统一。

25. 价格写的是 "USD 5/month"，调研写的是 USD 5/store/mo（`research…:88`）。另外，"within 31 days" 等于断言 Loyverse API 只保留 31 天，这一点调研标为 [U]（`:88`）。改成 "as far back as Loyverse gives"。

26. 进度条第 4 步叫 "Switch from sample data"，可是样本数据其实在第 1 步的复选框里就切换了。改步骤名，或者把复选框挪走。

27. "Other connections" 少了 Lalamove 和 EasyParcel（手机版 42 和 28 屏都有）。

28. 面板 A 的说明写 "reads receipts, refunds and items"。后端只调用 `/stores` 和 `/receipts`。改成 "receipts (with their items) and store names"。

29. 手机版 37 以 Loyverse 登录为主，电脑版只有 key 加一句 "once Loyverse approves"。后端只支持 key，所以电脑版是对的，该改的是手机版 36、37、40、43（跨设计）。

30. 预览里没显示后端的 `skipped` 计数（日期或数量写错的行，`pos-sync:64`），只显示了 customAmounts。加一行 "Rows not readable: 0"。

## 与后端对得上的地方（核对过）

- 预览的各项计数都对应 `PosPreview`：receipts、lines、new products、refunds、cancelled、duplicates、custom amounts、covers。
- key 加密保存，界面显示末 4 位（"ends a91f"）。
- 导入时不带顾客姓名和电话（`asCsv` 只有 6 列）。
- 必须勾选样本数据复选框才能导入。
- Undo 窗口是 24 小时（`:26`）。
- 每小时检查，带 10 分钟重叠。
- Loyverse 里作废的收据会从这边删掉。
- 销售通知只当提示，收到后用 key 重新拉取（`hooks/loyverse/route.ts`）。
- 3 小时上铃铛，拒绝两次算失效，铃铛链接到 `view=connections`。
- 页面外观（Manage 标题、标签、深蓝加金色）和 `r5-01-desktop.png` 一致。

## 打分（模型估计，满分 100 → 69）

| 项目 | 得分 | 理由 |
|---|---|---|
| Working product | 27/40 | 主要流程和后端对得上，扣分点：第 1、2、3、7、12–16 条 |
| Real-world usefulness | 21/30 | 三栏布局省事，不用再"把 key 从电脑发到手机"；扣分点：后果没说清（第 1、19、21 条）、出路断了（第 17、20 条） |
| Creativity | 14/20 | 单笔测试是亮点，但它的数据后端拿不到（第 7、8 条） |
| Demo | 7/10 | 一帧里两个状态，时间也对不上（第 3、9 条） |

**冠军作品有、我们没有的东西（按影响排序）：**
1. 每个出错状态都有界面，还有一个"恢复"的帧（第 12–16 条）。
2. 删除和撤回动作有确认框，后果写明（第 1、19、21 条）。
3. 一帧只表现一个真实时刻（第 3、9 条）。
4. 单笔测试有后端撑着，并且用真机测过（第 7、8 条）。
5. 引导能一直走到第 2 步（第 20 条）。

## 交付说明

- **使用的 skill：** G/engineering/code-review，只读设计评审。
- **读过的文件：**
  - `CLAUDE.md`（已在上下文中）
  - 设计稿 PNG、`pos-connect-desktop.html`
  - `stockvia-shop-8-pos-connect.png`、`pos-connect.html`
  - `pos-sync/index.ts`、`connections/lib/loyverse.ts`、`screens/lib/pos.ts`、`api/hooks/loyverse/route.ts`、`api/jobs/pos/route.ts`、`vercel.json`、`screens/lib/workspace.ts`（第 230–250 行）
  - `screens/shop.ts`（grep）、`store.ts`（grep）
  - `stockvia-real-shop-spec.md`（goal 2、goal 7、POS 时间表行、Vercel 相关段落）
  - `research/2026-12-06-pos-connectors.md`（grep）
  - `pic/reviews/2026-12-07-reports-trend-r5/r5-01-desktop.png`
- **result/ 里的改动：** 无（只读）。
- **下载、安装、付费：** 都没有。
- **未验证的内容：**
  - Vercel Hobby 对高频 cron 的限制，以及会不会导致部署失败（凭记忆）。
  - Loyverse 作废收据时是否触发销售通知。
  - Loyverse 免费版 API 是否只给 31 天数据。
  - 第 2 步用到的 Loyverse 库存在 `loyverse.ts` 以外是否有实现。

## 第 1 轮之后修了什么（v2 设计稿 + 代码）

| 条目 | 处理 |
|---|---|
| 1 Undo 后果 | v2 D2 写明会删掉首次导入及之后所有 POS 销售、断开连接、样本数据不恢复；代码 `pos-connect.tsx` 加确认框 |
| 2 换 key | 后端新增 `replaceKey`（同一行、要求同一 store_id、清 refusals），D3 的故障格里放 "Paste a new key" |
| 3 时间线 | D2 统一为 Mon 7 Dec 10:45 这一个时刻 |
| 4 "1 counter" | 删掉 |
| 5 "before anything is saved" | 改为 "before any sale is saved" |
| 6 "nothing missed" | 改成只写时间 |
| 7 单笔测试数据 | `status()` 新增 `lastReceipt`（receiptId、soldAt、arrivedAt、lines） |
| 8 作废通知 | 文案改为 "shows within a minute, or at the next hourly check"；真机验证仍**未做** |
| 9 一帧两种状态 | 故障状态移到 D3 单独一格 |
| 10 重试时间 | 电脑和手机都写每小时检查（手机 43 改为 11:00 / 12:00） |
| 11 cron | jobs 路由在 `shopPos()` 为 null 时返回 204；Vercel 套餐限制**未验证**，留给用户决定 |
| 12–13 选店、连接出错 | D3 画了两家店和连接错误；代码已实现 |
| 14 已检查未导入 | Connections 行显示 "key checked, not imported yet · Finish" |
| 15 通知未开 | 状态里显示通知开/关 |
| 16 断开后 | D3 画了断开后的一格 |
| 17 EasyStore/Shopify | 改为 "Daily upload for now"，链接到上传页；手机 36 同步 |
| 18 StoreHub 等 | 链接到现有上传页（41 号屏），没有再画一帧 |
| 19 样本数据 | 改成琥珀色卡片，列出要删的全部内容，写明 Undo 不会恢复 |
| 20 下一步 | 加 "Next: items you reorder" 卡片 |
| 21 Disconnect | 加说明和确认框 |
| 22 按钮层级 | "Check the key" 用主按钮；D3 画了检查前的样子 |
| 23–30 文案 | Key stopped working、USD 5 per store、"as far back as Loyverse gives"、receipts 说明、Lalamove/EasyParcel 行、手机 37 以 key 为主等，都已统一 |

没修：Loyverse 库存（39b/39c，不在范围内）；"Rows not readable" 一行（预览只在不为 0 时显示）。

## 第 2 轮（最后一轮，只读子代理）：72/100

截图：`pic/reviews/2026-12-07-pos-connect-desktop-r2/`（评审在 3993 端口用伪造的 Loyverse 实际走了一遍，宽度 1440 和 390）。

评审亲自跑过：指定测试 178/178 通过，`lint:boundaries` 无违规，`tsc` 只报别人的 `scripts/forecast.ts`；完整 `npm run check` 没跑。另写了 8 个探针（内存 PGlite），并用 Playwright 走完连接、预览、导入、Check now、退款、宕机、漏掉通知、Undo、重新连接、两家店。

| 项目 | 分数 | 主要扣分 |
|---|---|---|
| Working product | 29/40 | 漏单（−5）、Undo 越过 24 小时（−3）、密钥换了没人知道（−2）、退款显示和宕机措辞（−1） |
| Real-world usefulness | 21/30 | 从没对过真实 Loyverse；预览可能超时（未验证）；漏单正好发生在真实使用中 |
| Creativity | 15/20 | 通知只当提示、预览先跑一遍再回滚、单笔测试、key 加密 |
| Demo | 7/10 | "× -1"、"1 refunds"、页面外壳和设计稿不一致 |

### 找到的错误和处理

| # | 问题 | 级别 | 处理 |
|---|---|---|---|
| 1 | 销售通知把 `synced_until` 往后推，没收到通知的收据和作废会永久漏掉（探针和真机都复现了） | 重要 | 已修：通知只更新最近销售、检查时间和状态，不再移动下次检查的起点（`pos-sync/index.ts`，`checked(…, advance)`）；测试 "a sale notification does not move where the hourly check starts" |
| 2 | 服务器端 Undo 不检查 24 小时，也不是原子操作；过期的标签页会删掉近一天的销售 | 重要 | 已修：Undo 在一个事务里先检查首次导入是否还在 24 小时内，再撤销并断开；通知在提交后再删（best effort）；测试 "Undo after 24 hours is refused and takes nothing out" |
| 3 | `POS_KEY_SECRET` 改了或太短时，检查直接抛错，状态还是 Connected，铃铛也不响 | 重要 | 已修：打不开的 key 直接算 "Key stopped working"，马上上铃铛，页面出现"粘贴新 key"；测试覆盖换密钥和 5 位密钥两种情况 |
| 4 | 未导入时，每次渲染都从 Loyverse 拉全部收据，可能超时 | 一般 | 部分修：页面加 `maxDuration = 60`。预览结果缓存**没做**（超时只是推测，未验证；留作以后） |
| 5 | 退款被显示成 "Newest sale in: Butter × -1" | 一般 | 已修：只取销售，排除退款；有测试 |
| 6 | Loyverse 宕机（5xx）被说成 "refused" | 一般 | 已修，只改 Loyverse 接口：显示 "Loyverse is not answering right now (503)"。共用的 `http.ts` 没改（HitPay 也用它，那是 Session A 的） |
| 7a | 重试时也显示"粘贴新 key"，没有下次检查时间（第 1 轮第 10 条其实没修） | 一般 | 已修：只有 Key stopped working 才显示输入框；重试时显示 "Next check …"，以及 Loyverse 的原话 |
| 7b | 页面外壳：没有 "‹ Connections"，进度条没有文字 | 一般 | 已修：加了面包屑，进度条带 4 步名称（手机上只显示进度条） |
| 7c | 价格写法只修了一半 | 一般 | 已修：代码、马来文、手机版 38 都改成 "USD 5 per store a month"，手机版已重新渲染 |
| 7d | 出问题时 Next 卡片还写 "Sales now come in by themselves" | 一般 | 已修：出问题时只写 "Step 2 of 4." |
| 8 | 单复数（"1 refunds"）、Connections 日期写死 en-MY、0 家店也能连、空店看不到单笔测试卡、webhook 先读完请求体再判断大小、"Use another key" 不像按钮 | 小问题 | 全部已修（0 家店会被拒并有测试；空店也显示单笔测试卡，只是没有 Undo；webhook 先看 content-length，有测试） |
| 8 | 中文和马来文界面里，Loyverse 原话仍是英文 | 小问题 | 没修：那是 Loyverse 的原话，界面上已标明 "Loyverse said:" |

### 修完之后的复核（我亲手做的）
- 测试：`pos-connect` 16 个（新增 5 个，都先失败再通过）、`pos-routes` 5 个（新增 1 个）、`connections` 全部、locale 中 POS 相关项全部通过。`lint:boundaries` 无违规。`tsc` 只报别人的 `scripts/forecast.ts`。
- locale 测试有 1 项失败：`ui/owner/sales-trend-model.ts`，是别的会话正在写的未跟踪文件，不是 POS 的。
- 在 3993 端口用评审留下的副本和伪造的 Loyverse，以 1440 和 390 两种宽度走了一遍：连接 → 导入 → 宕机（重试面板：没有 key 输入框，有下次检查时间，有 Loyverse 原话；Next 卡片只写 Step 2 of 4）→ 恢复后 Check now。服务器已按 PID 停止，没碰其他端口。

### 仍未验证
- Loyverse 作废收据时会不会发通知、退款数量的正负号、API 字段名：需要真实的免费账号录一次数据。
- Vercel Hobby 的 cron 限制，以及预览在大店是否超时。

## 用户确认（2026-12-07）
用户已通过电脑版设计稿 8b，以及按它做的页面和后端。下一步：对 POS 代码做代码评审（最多 2 轮）。
