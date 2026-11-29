# 评审第 2 轮：`interaction-design.md`（第 2 版，2026-11-29）

评审人：评审 subagent（新上下文，只读）。本步使用：`G/productivity/grilling`、`G/engineering/domain-modeling`。主 agent 照它的回报整理写入本文件，结论和分数没有改动，只删了重复的叙述。
标准：比赛冠军。分数是模型的估计，不是评委的分数。行号指交互第 2 版。

## 结论

上一轮的 20 条问题基本都修了：死路、方案 C 改成按样本数校准、画框改成文字、P0/P1/P2、demo 模式、当场退给司机、Extra Batch、换人，GLOSSARY 也补了 6 个词条。但还没过关。

| 评分项 | 分数 | 占满分 | 过关线 80% |
|---|---|---|---|
| Working product（40） | 31 | 78% | 未过 |
| Real-world usefulness（30） | 25 | 83% | 过 |
| Creativity（20） | 16 | 80% | 刚好 |
| Demo（10） | 7 | 70% | 未过 |
| **合计** | **79 / 100** | | **未过关** |

## 实测

- 用 playwright 和 mermaid 11.4.1、10.9.1 渲染 4 张图：都能解析和渲染。收货图和 Bake Plan 图没有死路；店长图有 3 处问题，登录图有 1 处死路。
- 走了店员、师傅、店长、评委（桌面浏览器）四条流程。
- 对照后端：grep `app/src/packages/{vision,returns,db/migrations,demo-bakery}`，有 4 处对不上。
- `DESIGN.md` 当时还不存在，交互 L3 却引用了它。
- **未验证**：真机行为、计时、ILMU 实际延迟、`photo_issue` 和 `defect_locations` 的输出效果。

## 状态图剩下的问题

| # | 问题 |
|---|---|
| R1 | 没有订货单的送货又跳过单据，会走进一个空的 InvoiceReview，而且没有「Add item」 |
| R2 | 重拍的边在 P0 里没有触发源：`photo_issue` 是 P1；单据的 schema 也没有 `photo_issue` |
| R3 | `Queued → Saved` 的「重新打开」，在 P0 只存内存的 outbox 下做不到 |
| O1 | 从退货进入发送后，按 Not now 会去订货的 Drafts，回不到原来的地方 |
| O2 | 中间某条按 Skip，后面的消息就断了；最后一条被 Skip，流程永远到不了 Tracking |
| O3 | 没有 `Today → Tracking`，第二天进不去，也没有 Orders 分页 |
| O4 | demo 模式不会离开 app，所以 AskSent 永远不会出现，评委会卡住 |
| L1 | DemoHome 没有出边，而且和 §8 写的「先选角色」不一致 |

## 后端对不上（P0 实际做不出来）

| 交互 P0 | 后端现状 |
|---|---|
| Returned on delivery | `returns/index.ts` L9 的状态里没有这一项；退货草稿只在 `close_delivery` 时由数据库自动建立。另外 migration `0002` 的 check 约束缺 `refunded`，而 TS 那边有，这是后端自己的 bug |
| Extra Batch | 只有 `bake_plans.actual_quantity`，确认后被 trigger 锁定（`0005_hardening.sql` L36、L69） |
| `photo_issue`、`defect_locations` | `vision/lib/prompts.ts` L14 没有这两个字段 |
| demo 店隔离 | 现有的 seed 店叫「Roti Kita Bakery」，没有 store id 这一层 |

## 差距（按影响排序）

1. **[important]** 一半的产品没有交互设计，也没有全局导航：Insights（demo 0:50–1:20 讲的就是它）、Waste 记录、POS CSV 上传、库存、Settings。
2. **[important]** 店长发送流程的 O1–O3：要记住从哪里进来；Skip 之后接着发下一条；加 `Today → Tracking` 和 Orders 分页。
3. **[important]** demo 模式：
   - DemoHome 没有出边；
   - 所有评委共用同一份状态，要改成每个会话一个沙盒，或加 Reset；
   - AskSent 不会出现；
   - 完全依赖 ILMU 实时调用，样本照片要缓存一份结果；
   - 要限制上传。
4. **[important]** §9 没有列出每一项需要的后端改动。
5. **[important]** P0 没有任何防照单全收的机制：Spot Check 应该放进 P0，「亲眼看过」要定义成可以量的东西。
6. **[important]** R1 要加「+ Add item」；R2 改成卡片上一直有「Retake」按钮。
7. [nit] L3 的引用（`DESIGN.md`、第 3 版设计图）。
8. [nit] Queued 的「重新打开」要标成 P1。
9. [nit] 早上没有 Bake Plan 时显示什么。
10. [nit] 某项 0 arrived、单据上多出订单没有的品项、部分到货后 Tracking 显示什么。
11. [nit] 收货中途闲置被退回选名字后，回来只需输入 PIN，Draft 要保留。
12. [nit] FixNumber 改的号码要不要存回供应商设定。

**冠军作品会有、我们还没有的**：
1. 评委能不受别人影响地完整走一遍，ILMU 失效时也能跑。
2. 比赛期间就有的「AI + 人」真实数字。
3. demo 讲到的每个画面都有设计。
4. 交互、后端、测试三者对得上。

## 评审的交付说明

- 用了 grilling、domain-modeling；读了 code-review，但这里没有 diff，所以没用。
- 没有改项目文件，脚本和截图在 scratchpad `review2\`。
- 没有下载安装，只在浏览器里载入了 mermaid。
