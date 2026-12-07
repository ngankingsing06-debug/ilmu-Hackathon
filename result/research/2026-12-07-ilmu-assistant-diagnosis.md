# ILMU 助手：为什么有些指令执行不到（2026-12-07 诊断）

用户反映：在 ILMU 面板里说「can u help me to do these step?」，ILMU 回答「Let me open the Purchases report for you now」，但什么都没发生；再问「have u open it?」，它又道歉。用户想要的是：一句「帮忙 connect pos system 和店铺的数据」就一键完成，下单也能一键安排，有进度条，并且看得见一个鼠标在页面上移动、操作，而不是直接跳页面。

**状态**：只做了诊断和方案，没有改代码。用户决定等另一个会话把 ILMU 助手当前这一版做完，再决定由谁接手。

## 怎么测的

用真实的 ILMU（`ilmu-mini-v3.3`，`temperature 0`），通过 `askIlmuAssistant`（`app/src/packages/screens/assistant.ts`）跑 5 种说法，每种 2 次。脚本在 scratchpad，没有放进仓库。

| 说法 | ILMU 返回 | 结果 |
|---|---|---|
| 「open purchases」 | `task`：打开 Purchases | 两次都执行 |
| 截图里那段对话（「can u help me to do these step?」） | `reply`：「Let me execute that for you.」 | 只说不做 |
| 「have u open it?」 | 第一次 `reply` 说「I have opened…」（其实没开），第二次道歉 | 编造 |
| 「帮忙 connect pos system 和店铺的数据」 | `reply`；第二次把 `{"type":"task",…}` 写在文字里，程序当文字显示 | 不执行 |
| 「帮我一键安排明天要跟供应商下的订单」 | `reply`：反问 | 不执行 |

## 原因

程序（主要）：

1. **说话和做事二选一。** `responsePlan` 只能是 `reply` 或 `task`。模型选了 `reply`，即使文字里答应要做，也什么都不执行。
2. **对话记录里没有「真的做了什么」。** `ilmu-assistant.tsx` 只把文字消息传回给模型，没有记录哪一步执行成功了，所以模型会说「我已经打开了」。
3. **动作清单里没有用户要的事。** 现在只有 7 种：`navigate`、`catalog`、`order`、`orders`、`set_restock`、`adjust_restock`、`pickup_ready`。连 POS、导入店铺数据、向供应商询价、准备下单都没有；系统提示词还写明「sending purchase orders … outside your available actions」。
4. **执行方式是直接跳页面。** `router.push(href)`，没有可见的操作过程。现在的「进度」只是一列步骤加上 Done、In progress 文字，没有进度条。

模型（次要）：`ilmu-mini` 会编造（例如提到没接的 Toast、Square POS），也不擅长自己规划长步骤。

## 现实限制

- 连 POS 需要店主自己的 Loyverse 密钥；导入店铺数据需要店主选两张表格文件。ILMU 只能停在那个输入框，等店主填，然后继续点检查、预览，导入前再等店主确认。
- 「一键下单」做不到一口气完成：询价发出去之后，供应商在 Telegram 上的回复要几分钟到几小时。只能先发询价，回复到了再整理到 Review。照 ADR-0014，最后的 Yes 还是店主点。

## 三个方案（推荐 C）

- **A. 虚拟鼠标点真的按钮。** 每个会用到的按钮加固定标记（例如 `data-ilmu="restock.ask-suppliers"`），鼠标移过去，高亮，点击，跑和店主亲手点一样的流程。所见即所得，演示效果最好。代价是改界面容易弄坏 ILMU，所以要加一条测试，检查每个标记都还在页面上。
- **B. 后台直接做，鼠标只是动画。** 快、稳，但鼠标显示的可能和实际做的不一样，像在演戏，也损害信任。
- **C. A 加流程配方。** ILMU 只负责听懂意图和参数（例如「连 POS」「准备订单」「明天牛油加 2 包」）；每件事点哪些按钮，由代码里固定的配方决定。鼠标照配方点真的按钮，进度条就是配方的步骤，遇到密钥和文件停下等店主。这样避开 `ilmu-mini` 规划能力弱的问题。

**不管选哪个方案都要做的两件事**：

1. 回答格式改成一个对象，同时带「要说的话」和「要做的步骤」，不再二选一。
2. 每一步执行完，把「执行了什么、成功没有」写回对话记录。做不到的事要明确说「这件我还不会」。

**反方审视 C**：配方是写死的，配方以外的事做不到，会显得能力少。但这比现在「答应了却没做」诚实。

## 开工前

- 先在 `pic/` 出进度条和鼠标的设计稿，用户确认后再写代码（记忆「design first in pic/」）。
- 另一个会话正在改 `ilmu-assistant.tsx`、`assistant.ts`、`ilmu-actions.ts`、`ilmu.css`，不能两边同时改。

## 2026-12-08 补充：「它是在跑固定规则吗？」

用户截图：说「你可以帮我跟 Alat Bakeri Global 下订单吗」「我要跟他买东西」，ILMU 打开 Suppliers、筛选 Purchases（0 条），卡片显示「Done · 100%」，其实什么都没订。

**怎么测的**：同样用 `askIlmuAssistant`，真实 ILMU，`temperature 0`，每句一次 [S-测]。

| 说法 | `ilmu-mini-v3.3` | `ilmu-v3.1` |
|---|---|---|
| 帮我跟 Alat Bakeri Global 下订单 | 打开 Suppliers，再筛选采购单 | 反问「您想订购什么产品？」 |
| 我要跟 Alat Bakeri Global 买东西 | 打开 Suppliers | 打开 Buy |
| 我的牛油还够卖几天？ | 打开 Catalog 搜 butter | 一样 |

**原因（程序为主，换模型不够）**：

1. ILMU 看不到店里的数据，所以答不了问题，只能开页面。
2. 能做的事是一张固定清单（7 个页面动作加 3 个配方），没有「向某一家供应商下单」。
3. 「完成」只表示步骤跑完，不表示用户要的事办到了。

**改法（方案 C，grilling-log Q63）**：每句话带上店铺事实，改用 `ilmu-v3.1`；提问用真实数字回答；办事走带参数的配方；做完由 ILMU 对照要求写结尾并给出 `met`。

**改完后同样的话，真实 ILMU 的回答** [S-测]（事实是手写的样本，5 个商品、3 家供应商）：

| 说法 | 回答 |
|---|---|
| 帮我跟 Alat Bakeri Global 下订单 | 配方 `order_tomorrow`，`suppliers: ["Alat Bakeri Global"]` |
| 我的牛油还够卖几天？ | 「还够卖 4 天」，不开页面 |
| 明天要买什么？大概多少钱 | 列出 3 家供应商和总价 RM 603.60 |
| 跟 Kedai ABC 买面粉 | 「Kedai ABC 不在供应商列表中」，不执行 |
| 帮我付款给 Alat Bakeri Global | 说做不了，由店主在银行 app 付款，不开页面 |
| 做完后的结尾 | 「询价已发出…等待供应商回复」，`met: false` |

每次回答 0.3–0.7 秒。在应用副本上用真浏览器走过同样的流程（示例店，6 家供应商），截图在 `pic/ilmu-agent/understands-2026-12-08/`。

**还不会的**（推断，没有逐一测）：按用户说的数量下单（「跟 Alat 买 5 个蛋糕模」，现在只按采购清单上的数量）；一句话里连着做两个配方；退款的回答里它自己加了一句「在 Stockvia 标记已退款」，这个功能没有核对过是否存在。
