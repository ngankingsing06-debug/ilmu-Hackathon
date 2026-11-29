# 06: Confirm the Bake Plan, consume ingredients, see leftovers

**What to build:** a baker confirms today's Bake Plan in one action (done as planned) or with per-product changes; confirmed production consumes ingredients by Recipe into the stock ledger exactly once; the day summary shows produced, sold, left per product.

**Blocked by:** 05

**Status:** done (2026-11-28, tests green, mutation-checked)

- [x] Done as planned records actual = planned for every product
- [x] Consumption = production x Recipe, written once even if confirm is repeated
- [x] left = produced - sold in the day summary
