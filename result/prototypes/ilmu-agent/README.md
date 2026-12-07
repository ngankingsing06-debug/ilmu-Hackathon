# ILMU agent: recipes, a progress bar and a visible cursor (design, 2026-12-07)

The user asked for three things on 2026-12-07:

- A progress bar, to see how far ILMU has got with each task.
- One sentence, such as "帮忙 connect pos system 和店铺的数据" or "arrange tomorrow's order", should do the whole job.
- "我不要他直接跳转的，我要一个鼠标在那边移动操作": a cursor that moves and acts on the page, not a jump to another page.

The diagnosis of why some instructions did nothing is in `../../research/2026-12-07-ilmu-assistant-diagnosis.md`. The decisions are Q60 (plan C: recipes and a cursor on the real buttons) and Q61 (order for tomorrow stops twice) in `../../grilling-log.md`.

**Status:** approved 2026-12-07 ("可以") and built (`app/src/ui/owner/ilmu-assistant.tsx`, `ilmu-cursor.tsx`, `ilmu-recipes.ts`). On 2026-12-07 the user sent their own design image for the sidebar, and it replaced the navy panel drawn on these boards (grilling-log Q62). The built sidebar was walked on a test copy of the app (its own sample-shop database, port 3994) on 2026-12-08. Screenshots are in `pic/ilmu-agent/sidebar-v2-2026-12-08/`:

| Screenshot | What it shows |
|---|---|
| 01-empty | The sidebar with nothing asked yet: the sparkle title, the "补货助手" chip, the avatar and the quick tasks. |
| 02-restock-assistant-menu | The chip opened, showing the quick tasks. |
| 03-price-limits-yours | "Order for tomorrow" with items that have no price limit. The cursor rests on "用建议上限" and ILMU waits for the Owner. |
| 04-order-plan | The order plan: 6 Suppliers, one row opened to its items, and Send / Not now. |
| 05-pos-waits-for-key | "Connect the shop's data" waiting at the Loyverse key field, with the callout. |
| 06-stopped | After Stop: the steps that ran are ✓, the one running shows "已停止", the rest "未进行". |
| 07-phone | A phone: the panel, the pill waiting with "查看订单计划", the plan in the panel, and Not now. |

The run in a real browser found the price-limit gap, the red "stopped" marks on steps that never ran, and the cursor showing on top of the phone panel. All three were fixed before these screenshots, except 07-phone frame 3, which was taken before the cursor fix.

## The boards (`pic/ilmu-agent/`)

| Board | What it shows |
|---|---|
| 01-connect-running | "帮忙 connect pos system 和店铺的数据". ILMU names the recipe ("连接店铺数据", 6 steps) and says it will stop for keys and files. The run card shows the bar, what it is doing now, and each step: done, in progress, "要你来" (you do it), not yet. The cursor, tagged ILMU, has come along a dotted path to step 1's card, which has a gold ring. |
| 02-waits-for-key | The recipe stops at the Loyverse key field. The cursor rests there with a callout: "only you have the key, I won't fill it in". The bar is striped and the line turns gold: "等你：贴上你的 Loyverse 密钥". Buttons: "我贴好了，继续" and "停止". Each finished step stays in the log as a ✓ line. |
| 03-ask-before-quotes | "帮我一键安排明天要跟供应商下的订单". The cursor is on "Ask Suppliers for quotes" and ILMU asks once, listing who gets what and noting that a Supplier who has not tapped their link waits. The later steps show the wait ("几分钟到几小时") and that the Owner taps Yes. |
| 04-yes-is-yours | Replies are in and the panel is closed. The run carries on in a pill at the bottom right. The cursor rests on "Yes, order" with why this offer is good. ILMU never taps it. |
| 05-phone-and-not-yet | On a phone there is no mouse: a tap mark shows where ILMU is pressing, and the panel shrinks to a bottom sheet holding the bar and what is needed from you. Right: something no recipe covers gets "这件我还不会", plus the part it can do. It no longer says "I'll do it" and then does nothing. |

## How it is drawn

`board.html` uses the app's own `tokens.css` colours and `ilmu.css` panel styles. The pages behind the panel are drawn by hand to look like the live ones; they are not the live pages. `shot.py` screenshots the boards:

```
python -I shot.py board.html ../../../pic/ilmu-agent
```

## Behaviour behind it (for building, after approval)

- **One answer, not two.** ILMU's answer always carries both what to say and what to do: a recipe with its details, or nothing. Saying "I'll open it" without doing it can no longer happen.
- **What really ran goes back into the conversation.** Each step's result ("opened Purchases ✓") is written into the history ILMU sees, so it cannot claim something it did not do.
- **Recipes live in code.** Each step names a stable mark on a real button or field (for example `data-ilmu="buy.ask-suppliers"`). The cursor moves to it, the ring shows, then it clicks the real element, so the same server action runs as when the Owner taps it. A test checks that every mark a recipe uses exists on its page, so a UI change cannot silently break a recipe.
- **Stops:** a secret, a file, sending to Suppliers, and Yes.
