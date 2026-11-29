# 11: Demo bakery and a full simulated day

**What to build:** a deterministic demo bakery (products, Recipes, Suppliers incl. one Contract Supplier, 8 weeks of POS receipts with planted patterns: kaya roll sells out on Tuesdays around 2pm, Substitution to pandan roll, a bundle, a declining product, Christmas uplift) and `npm run simulate`, which runs one full day through `day` and prints the summary.

**Blocked by:** 02, 03, 04, 05, 06, 07, 08, 09, 10

**Status:** done (2026-11-28, npm run check green, mutation-checked)

- [x] The planted patterns are found by the system
- [x] simulate prints receiving result, day summary, tomorrow's Bake Plan, purchase orders and messages
- [x] S1 full-day integration test passes
