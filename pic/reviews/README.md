# Review screenshots

Every review round puts a few key screenshots here, passed or not; the rule is item 1 of "Review" in CLAUDE.md. The screenshots are taken at 375×812 by the read-only review subagent, chosen by the main session and copied here. The review reports are under `result/reviews/`, with the same file names.

| Folder | Score | What to look at |
|---|---|---|
| `2026-11-29-frontend-r1/` | 59, not passed | Entry, Staff home, the Bake Plan Undo bar and done page, Throw away, the empty Owner page |
| `2026-11-29-frontend-r2/` | 66, not passed | Staff home; `10-throw-after` is the I-B "0 l left" empty row; checking and finishing the eggs at receiving; the cream quantity mismatch and the Spot Check; `42` is the problem of all judges sharing one Demo Store (I-D); `72` is the Owner's Return draft |
| `2026-11-29-frontend-r3/` | 70, not passed | Staff home; receiving check and Spot Check; the Owner's Sell-out card, What to buy, the confirm sheet, Tracking; `44` is A's progress being wiped after a 4th judge came in (I-1); `45` is the entry still not responding 1 second after a tap (I-2) |
| `2026-11-29-frontend-r4/` | 71, not passed | The entry responds immediately on tap; the egg card at receiving and the cream quantity mismatch; Sell-out, the confirm sheet, Tracking; `20` is the closed loop not visible when choosing Owner directly (I-D); `70` is a 500 appearing when 12 judges use it at once (I-A); `42` is progress restored by replay after a sandbox was pushed out |
| `2026-11-29-frontend-r5/` | 74, not passed | Entry; the egg card (bad goods have no marked location); the cream quantity mismatch; `43` is the closed loop seen after entering directly as Owner and pressing Play; Sell-out; `49` is What to buy (kg with 3 decimal places, no egg row); Orders; `55` is "Tomorrow is ready" still showing after all messages were sent, with no wrap-up |
| `2026-11-29-frontend-r6/` | 74, not passed | Staff home shows no quantities; the egg card; `18` is cream with only two options and no "Other"; Owner after pressing Play; What to buy showing the rejected eggs; the wrap-up card; `52` is a person in the middle of using it being kicked back to the busy page (I-1); `49` is 10 people coming in at once and 7 being turned away (I-2) |
| `2026-11-29-frontend-r7/` | 76, above 75; the review loop stopped at this round | Staff home; the egg card; Other… 5 l; the result of a custom CSV import; Sell-out; Orders; `61` is a returning judge blocked at the busy page (I-1, I-2); `21` is the Add item error message far from the form |
