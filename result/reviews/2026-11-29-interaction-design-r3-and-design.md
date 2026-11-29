# 评审第 3 轮：交互设计第 3 版（A）＋ DESIGN.md 和 6 张设计图（B）

评审人：评审 subagent，新上下文、只读。本步使用：`G/engineering/code-review`（没有 git diff，只借用它 Standards 和 Spec 两个方向的做法）、`G/engineering/prototype`。主 agent 照评审回报整理写入本文件，分数和结论没有改动。
标准：比赛冠军。分数是模型的估计，不是评委的分数。

## 结论

| | Working（40） | Real-world（30） | Creativity（20） | Demo（10） | 合计 | 过关？ |
|---|---|---|---|---|---|---|
| A 交互第 3 版 | 33（83%） | 25（83%） | 17（85%） | 7（70%） | **82** | 未过：Demo 低于 80%，还有 4 条 important |
| B DESIGN + 6 张图 | 31（78%） | 25（83%） | 16（80%） | 7（70%） | **79** | 未过：Working、Demo 低于 80%，还有 5 条 important |

- **A 已经评满 3 轮**（61 → 79 → 82），照 CLAUDE.md 停止评审，把剩下的问题照实交给用户。
- **B 是第 1 轮**。
- 前两轮提出的问题，A 全部修好了。剩下的 important 集中在一件事上：demo 和设计图里出现了 P0 做不出来、或者后端还没有的东西。

## 实测

- Mermaid：4 张图用 11.4.1 和 10.9.1 都能渲染。用可达性脚本检查过，**没有到不了的状态，也没有死路**。
- 设计图：
  - 6 张 PNG 逐张看过，6 个 HTML 用自动检查跑过：没有被截断的文字。
  - 有大量 9–10.5px 的字，以及 40px 高的按钮。
- 对比度用 WCAG 公式算过。
- 后端用 grep 核对过：`app/src/packages/` 的 returns、migrations 0001、0002、0005、prompts、demo-bakery。
- **未验证**：真机行为、ILMU 的延迟、`defect_locations` 和 `photo_issue` 的输出效果。

## A 的 important

- **A1：demo 沙盒照现在的写法，P0 做不出来。**
  - 后端没有 `store_id`：0001 的表没有，grep 也零结果；权限只按角色分，只有一家店。
  - 加 store 隔离要改约 15 张表、所有 RLS policy 和所有 definer 函数。
  - DESIGN 写横条「resets nightly」，和交互的「每人一个沙盒」互相矛盾。
  - 改法：demo 用**独立的数据库**（另一个 Supabase project，或独立的 schema）。在两种做法中选一种：每个会话一个 schema；或所有人共用一份 demo 数据，加 Reset，每小时自动重置。
- **A2：demo 脚本和设计图用到了 P1，或还没设计的功能。**
  - Bundle 是 P1，但 demo 0:50–1:20 要讲。
  - AI 漏判提示是 P1，但出现在 `pic/04`。
  - 照片链接页 `/r/<id>` 没设计，退货消息里的链接会 404，而它是「给供应商的拒收证据」这个卖点。
  - 改法：`findBundles` 已经有了，Bundle 卡升到 P0；`/r/<id>` 也进 P0，做成只读页，用签名网址、有过期时间。
- **A3：发送流程的状态只存在内存里。**
  - iOS 的 PWA 切去 WhatsApp 后，回来时页面可能被重新载入。AskSent 就不见了，店长可能重复下单。
  - 改法：打开 wa.me 之前，先把 `opened_at` 写进服务器。app 启动时，只要有打开过、还没回答的消息，就直接进 AskSent。§10.3 加一条测试：从 WhatsApp 回来前，先在多任务里关掉 app。
- **A4：Staff PIN 放在公开网址上。**
  - 登录页列出了店员名字，4 位 PIN，连错 5 次锁 5 分钟，大约 2–3 天能猜中一个（推算）。也能故意输错，把店员锁在外面。
  - `users` 表只有 `id, name, role`。
  - 改法：PIN 只在店长登录过、注册过的店里手机上有效；§9 写清楚要加 `pin_hash`、`failed_attempts`、`locked_until`，Owner 用 Supabase Auth。

## A 的 nit

1. `refunded` 已经在 0005 L160–163 修好了，§9 那句过时了。
2. `bake_plans_guard` 对所有角色都锁定，「店长可以改原数字」需要一个新函数。
3. GLOSSARY 的 Spot Check 定义和 P0 不一致。
4. 状态图缺 `LabelReview → LabelPhoto`（重拍标签），也缺「Type it instead」的边。
5. demo 按了「Mark as sent」以后还要再问 AskSent，多余。
6. Waste 的「Arrived bad? Make a return instead」要在 `close_delivery` 之外另建退货。
7. 72px 按钮和卡片列表的版面有冲突，见 B2。

## B 做得好的（评审亲眼确认）

- 红色、琥珀色的规则全部守住，没有绿色。
- Staff 画面没有任何 `RM`。
- 照片上没有画框；文字写的位置和图上裂蛋的位置一致。
- 金额都算对了：374.50、250.50、缺 6 kg、67.50。
- 和交互第 3 版对上的细节：AskSent 四个选项、确认面板没有默认按钮、Tracking 的 auto 步骤、改数字后写真实后果、Switch、两种单位。

## B 的 important

- **B1：`pic/04` 和 `pic/03` 的剧情矛盾。** 03 里草莓是 Needs Inspection，不是 fresh，所以不算 AI 漏判；而且校准是 P1。改法：换成 P0 真的会有的东西，例如「Today's checks: 9 items seen by hand · you changed AI 1 time」。
- **B2：收货按钮的大小和规范冲突。** 卡片里的按钮是 40px（换算约 48px），拒收步进器的按键约 36px；ItemReview 也没有往下一步的主按钮。要在两种版面里选一种：一次只显示一张卡，底部固定 72px 的 Accept / Reject；或者保留列表，卡内按钮 56px，底部固定一个 72px 的 Next。
- **B3：没有 demo 模式的设计图。** 改法：加第 7 张，画 3 屏：选角色、选样本照片、Mark as sent。
- **B4：图上有 P1 的功能。** 04 的 Slowing down 和 Bundle、05 的照片链接，跟 A2 一起决定。
- **B5：对比度不过关。**
  - spoiled chip：`#D92D20` 在 `#FEE4E2` 上是 4.01:1，不过关。改用 `#B42318`（5.45:1）。
  - 没选中的分页：`#AFAFAF` 在白底上是 2.19:1，不过关。改用 `#757575`（4.61:1）或 `--gray-600`。
  - DESIGN L39 要改成实际算出来的数字。

## B 的 nit

1. 06：顶部写「1 skipped」，但下面三条都标 Sent。
2. 04：今天是星期一，说明却写「Tuesdays」；04 写需求 ≈50，05 写 ≈49。
3. Needs Inspection 的图标用了三角形，DESIGN 写的是 `!`；中性提示也用了同一个三角形。
4. 03 的草莓卡和黄油卡没有 Retake。
5. 02：对不上的那一行还没选，Next 却已经可以按。
6. 03：退货方式是整批选一次，交互要求每个拒收项目各选一次。
7. 01：标题写「早上」，时间却是 11:38；Extra batch 只有一行文字；Use first 少了 Throw away。
8. 6 张图都没有撤销条。
9. 鲜奶油的到期日对不上（03 和 05）。
10. 05：「we raise」违反了交互 §2.5「不写 we」。

## 需要用户拍板

1. demo 沙盒的做法：独立的 demo 数据库 + Reset（推荐），还是每个会话一个 schema。
2. Bundle 卡和照片链接页 `/r/<id>` 要不要升到 P0。
3. 收货卡片的版面：一次一张卡，还是列表加固定的 Next 按钮。
