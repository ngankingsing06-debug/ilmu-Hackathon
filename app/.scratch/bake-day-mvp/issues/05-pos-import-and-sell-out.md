# 05: Import POS Sales Receipts and detect Sell-out

**What to build:** a POS CSV (receipt id, time, product, quantity, price) imports into Sales Receipts with line items (re-importing the same receipts does not double count); per day and product: units sold, revenue, best sellers, and the Sell-out time inferred from the last sale when the product sold out.

**Blocked by:** 01

**Status:** done (2026-11-28, tests green, mutation-checked)

- [x] Duplicate receipts are ignored on re-import
- [x] Daily sold / revenue / top products correct for a hand-made CSV
- [x] Sell-out time = time of the last sale when sold reaches produced
