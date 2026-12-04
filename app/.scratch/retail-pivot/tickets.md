Status: in progress (2026-12-01). DONE (expand phase): ticket 1 core + ticket 2 sales-move-stock + ticket 3 Reorder (migration 0016, `catalog` package, `sales` sold movements + `oversold` + the day's stock as `produced`, `planning.reorder`, `orders.suggest({ demand, deliverOnFor })`; tests `day/tests/retail.test.ts`, 3 mutations caught; Postgres 8/8). NEXT: shelf-count correction (ticket 2 rest), insights on retail (4), demo mini market + simulate (5), agent orders (6), documents (7); the contract phase (drop Recipes/Bake Plan) after the frontend switches. Spec: `spec.md`. Work them in order; each ends with `npm run check` green (and the Postgres tests when it touches SQL), and this file updated.
PRIORITY (grilling-log Q39–Q40, 2026-12-01): the three main features first: (1) Demand Forecasting, (2) Market Basket Analysis, (3) AI Purchasing Assistant (several quotes compared on total incl. delivery fee, minimum order and arrival; negotiation; re-compare on reply; one-tap order). Inspection, payment (DuitNow hand-off) and transport (Supplier delivers) are supporting roles.
DONE 2026-12-01: `purchasing.compareQuotes` (pure; `purchasing/tests/compare-quotes.test.ts`, 4 mutations caught).
DONE 2026-12-03 (grilling-log Q42): merged the final Stockvia frontend (`stockvia-retail-final`) on branch `stockvia-final-merge`. Its retail model replaces ours: `products.stock_item_id` + `stock_started_on` (was `ingredient_id`), `stock_movements.sale_line_id` (was `sales_line_id`), retail history via `salesFor(s, { retail: true })`; `0016_retail.sql` removed, `suppliers.lead_days` moved to `0017_supplier_lead_days.sql`. `orders.suggest` takes `retailDemand` (product ids) plus our `deliverOnFor`; `planning.reorder` and `catalog.addProduct({ stockStartedOn })` use the new model. Check green (483 tests), Postgres 8/8, production build and an Owner/Staff browser walk passed.
DONE 2026-12-03 (AI Purchasing Assistant backend, design reviewed 5 rounds: 69 → 80, `result/reviews/2026-12-03-quotes-design.md`):
- migration 0018: `supplier_quotes`, `agent_item_limits`, `agent_supplier_rules`, `agent_settings`, `negotiations`, `negotiation_messages`;
- `quote-reader` package: ILMU reads a Supplier's reply into a quote, every value checked against its words (numbers and dates), screenshots in two steps, sample reader for the demo;
- purchasing: `compareQuotes` (conditional free delivery, unknown fee), `compareOrder` (whole order, one fee per Supplier, honest baseline, order limit), `supplier-quotes`, `assistant` (limits, best recent real price for the same deal, saveReply), `negotiations` (one counter-offer, ready → accept, owner, close, every message kept), `orders.fromComparison` (quote or agreed prices, contract and unquoted items kept);
- negotiation: `decideNext` never accepts more than their first offer after a counter;
- agent: counter-offer, quote request and combined-order drafts; order message confirms agreed prices; `day/lib/messages.ts` passes them;
- retail demo seed: quotes (two marked samples), Bake Mart KL, limits, the sample reply; `screens/retail-demo-data.ts`;
- tests: 530 pass; designs `pic/stockvia-quotes-1..6`.
NEXT, waiting for the user's approval of the designs:
- review r5, N1: compare the best usable quote per Supplier (not the latest), keep owner-status replies out of recommendations, check item limits in compareOrder and fromComparison;
- N2/N3: `agreeAsOwner`, `negotiations.needsOwner()`, the no-reply rule;
- N4/N5: wire the Quotes step into Buy → Messages (`/owner/quotes`, EveningSteps with 4 steps, `whatToBuy` keeps comparison drafts, the Buy list priced from current quotes);
- N6: combined-order and free-delivery negotiation rule;
- N7/N8: no second counter-offer the same evening; the reader badge from `quoteReaderFromEnv`.
NEXT, in order:
  a. Quotes in the database (Supplier, item, unit price, delivery fee, minimum, arrival, valid until, source: reply / price list / sample, marked) and the comparison on each Reorder line; asking several Suppliers for a quote (one message each, agent); the reply read into a quote (ILMU text, validated; unreadable → the Owner); re-compare when a reply changes a quote ("free delivery"); the Owner's one tap sends the order to the recommended Supplier.
  b. Forecast: a promotion uplift the Owner sets for an item and dates; the basket partner of a promoted item gets its expected sales raised by the share of receipts they share ("coffee promotion → check croissants"); weekday vs weekend shown in the reason.
  c. Demo store: a baking-supplies shop (Q41) with weeks of POS receipts showing a weekend pattern, a festival peak, and bundles (flour + butter + cake box); two clearly marked sample quotes per demo item. Replace with the real shop's data once the owner's export arrives (questionnaire in result/).
  d. Then tickets 2 (shelf count), 4, 6 (payment hand-off), 7 (documents) and the contract phase.

## 1. Product is the stock item (the data model)
- Migration: one `products` table that is also the stock item (unit, pack size, default Supplier, selling price, aliases, safety stock); move Ingredient fields onto it; delivery lines, stock movements, Returns, purchase lines, Supplier prices and agent limits point at it. Drop recipes, bake_plans, production_corrections and their functions; keep Staff permissions (no buying prices, no ledger).
- Supplier gains lead time (days) and order weekdays.
- Code: receiving, stock, returns, purchasing, agent, auth, photos keep working on the new names; bake-plan package removed.
- Tests: keep and adapt receiving, Returns, Waste, permissions, auth, photos, negotiation; remove Recipe and Bake Plan tests.

## 2. A sale moves stock
- POS import writes one `sold` movement per receipt line (idempotent with the receipt; selling beyond stock is recorded and flagged).
- Stock-out detection: the time on-hand reached 0 on a day (replaces Sell-out time).
- Shelf-count correction with a reason (Staff), and the Owner's list of corrections.

## 3. Forecast and the Reorder list
- Forecast per item: median of same weekdays × trend × festive, stock-out days corrected, missing POS days left out.
- Reorder: lead time + review period, safety stock, usable stock by expiry, on the way, pack rounding; draft orders per Supplier.
- Worked examples from the spec as tests.

## 4. Insights on retail
- Substitution and lost sales from stock-outs (selling price); decline; bundles; slow-and-expiring items for an offer.

## 5. Demo mini market and simulate
- Seed a mini market (fresh: eggs, bread, vegetables, milk, yogurt; packaged: rice, oil, drinks, snacks) with weeks of sales and deliveries; `simulate` runs its day.

## 6. Agent orders (ADR-0007, ADR-0008)
- Reply reader (ILMU text → offer), negotiation threads and log, stop switch, Owner limits.
- Payment: DuitNow hand-off and a Billplz sandbox adapter. Transport: "you deliver or we book", Lalamove quote and booking with the vehicle rules. Fake-fetch tests; real sandboxes once the user's keys are in `.env`.

## 7. Documents
- GLOSSARY, proposal (English) and 企划书 (Chinese), track-card notes, interaction notes for the frontend session; a review subagent on the result.
DONE 2026-12-04 (grilling-log Q43): the AI Purchasing Assistant screens are built into Stockvia (Replenish → Buy → Quotes → Messages, /owner/quotes…, /owner/needs-you, limits, quote entry, combined-order deals, en/zh/ms). Code review 5 rounds: 76 → 79 → 75 → 79 → 76 (`result/reviews/2026-12-04-purchasing-screens.md`). 649 tests, Postgres 8/8.
NEXT (from round 5, waiting for the user):
- R5-1 agreeing to a late reply drops the item silently (wrong reason, savings counted for an unordered line, the valid price list hidden);
- R5-2 changes after the orders were sent create a duplicate set of drafts;
- R5-3 an absurd combined-order total can still be accepted in one tap;
- the round-5 nits; simulate/e2e for these paths.
Needs the user: real-shop evidence, ILMU key in app/.env, live URL, WhatsApp test number, the 2-minute video, the commit.
