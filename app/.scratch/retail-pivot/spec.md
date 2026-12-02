Status: ready-for-agent

# Spec: from a bakery to a small retailer (grilling-log Q37)

## Problem Statement

The product was built for a bakery: it bakes from Recipes, plans tomorrow's bake and consumes ingredients by production. The user's real target is a small general retailer (a mini market / kedai runcit with a fresh section). Such a shop produces nothing: it buys goods from Suppliers and sells them. Its daily questions are "what is running out, what should I reorder, from whom, how much", and "this delivery had broken or nearly expired goods: can I prove it and send them back". Bake Plans, Recipes and production make no sense to it, and a judge would see the mismatch at once.

## Solution

Rebuild the day around retail. Every product the shop sells is a stock item: receiving adds it, a POS sale removes it, Waste and Returns remove it. Tomorrow's Bake Plan becomes a daily Reorder list: for each item, how fast it sells (median of recent same weekdays × trend, with stock-out days corrected the way Sell-out days were), when it will run out, and what to order to cover the time until the next delivery plus a safety stock. Receiving with AI Inspection, expiry, Returns, Waste, purchase orders, the AI agent's negotiation, payment and transport stay as they are. The demo store becomes a mini market with fresh goods.

## User Stories

1. As the Owner, I want every product I sell to be a stock item with its unit, pack size and Supplier, so that the system knows what I hold.
2. As the Owner, I want a POS sale to reduce stock by what was sold, so that stock is right without counting.
3. As the Owner, I want stock to fall only by sales, Waste, Returns and corrections, and rise only by accepted deliveries, so that every change has a reason.
4. As the Owner, I want to import the POS export each evening (or as often as I like), so that sales and stock stay current.
5. As the Owner, I want a day whose sales were never imported to count as unknown, not as zero sales, so that forecasts are not dragged down.
6. As the Owner, I want to see each item's sales rate (per day, by weekday) with the reason behind it, so that I can trust the numbers.
7. As the Owner, I want days an item was out of stock recognised (stock reached zero before closing), and its true demand estimated for those days, so that running out does not make the item look unwanted.
8. As the Owner, I want a daily Reorder list: items that will run out before the next delivery could arrive, with how many to order, rounded to the Supplier's pack size, so that I order the right amount at the right time.
9. As the Owner, I want each Reorder line to show its sum (expected sales until the next delivery + safety stock − stock usable by then − on the way), so that I can check it.
10. As the Owner, I want stock that expires before it can be sold left out of "usable", so that I do not count goods I will throw away.
11. As the Owner, I want items that sell slowly and expire soon flagged, so that I put them on offer before they become Waste.
12. As the Owner, I want the Reorder list grouped into one draft purchase order per Supplier, so that the agent (or I) can send it.
13. As the Owner, I want items in long-term decline flagged, so that I stop ordering them.
14. As the Owner, I want items often bought together found, so that I can place them together or bundle them.
15. As the Owner, I want to see what customers buy instead when an item is out of stock, so that I know which shortages cost me sales.
16. As the Owner, I want the money lost to stock-outs estimated (units × selling price), so that I see what running out costs.
17. As Staff, I want to receive a delivery as before (invoice photo, goods photo, expiry label, accept or reject each line), so that only good goods enter stock.
18. As Staff, I want to record Waste from the shelf (damaged, expired) as before, so that stock stays true.
19. As Staff, I want a use-first list of items expiring soon (by date, not quantity), so that I move them to the front.
20. As Staff, I want a shelf-count correction (I counted 12, the system says 15), with a reason, so that theft and miscounts are caught.
21. As the Owner, I want shelf-count corrections listed with their size and reason, so that I see losses.
22. As the Owner, I want Staff never to see buying prices or Supplier terms, as before, so that my margins stay private.
23. As the team, we want a demo mini market with weeks of realistic sales and deliveries and a script that runs a full day, so that we can demo before a real store's data arrives.
24. As the team, we want the bakery-only features (Recipes, Bake Plan, production consumption, production corrections, usual daily amount) removed from the product and the tests, so that nothing contradicts the retail story.

## Implementation Decisions

- Domain: a **Product** is what the shop sells and stocks (the bakery's separate Ingredient and Product merge into one stock item: name, unit, pack size, default Supplier, selling price, aliases, safety stock). Sales Receipt lines reference it; deliveries, stock movements, Returns, Waste and purchase orders reference it. GLOSSARY.md is updated (Ingredient, Recipe, Bake Plan, Sell-out → Product, Reorder list, Stock-out).
- Stock: a sale writes a `sold` stock movement (one per Sales Receipt line, written by the import, idempotent with the receipt). The rule "sales never move stock" is reversed. Selling more than is on hand is recorded and flagged, not refused (the POS already sold it).
- Database: new migrations; the old tables (recipes, bake_plans, production_corrections) are dropped and their functions removed. Permissions stay in Postgres roles (ADR-0006); Staff still cannot read buying prices or the ledger.
- **Expand, then contract** (decided 2026-12-01, so the frontend session's screens keep compiling meanwhile): first add retail beside the bakery model, then let the frontend switch, then remove the bakery parts. During the expand phase the physical tables keep their names: a `products` row is what the POS sells, and it points 1:1 at the `ingredients` row that holds its stock (unit, pack size, Supplier, safety stock); `openStore` creates both from one call. A day's available stock (opening stock + accepted deliveries) plays the part production played, so the existing Sell-out and forecast logic becomes stock-out logic unchanged. Reorder feeds expected daily sales, per item, into the existing purchasing logic where planned production × Recipe used to go. Renaming the physical tables is left to the contract phase.
- Forecast: per item and target date, demand = median of the last 4–8 same weekdays (stock-out days corrected by the share usually sold by the time it ran out) × trend (capped 0.8–1.2) × festive factor. Days without a POS import are left out (as today). Output is a daily rate with reasons.
- Reorder: for each item, cover days = days until the next possible delivery from its Supplier (lead time) + the review period; need = expected sales over cover days + safety stock − stock usable over those days − on the way; order = need rounded up to the pack size. Items with need ≤ 0 are not listed. The existing purchasing modules (usable stock by expiry, short-before-delivery, draft orders per Supplier, the agent) are reused, fed by expected sales instead of planned production.
- Supplier lead time and order days become Supplier fields.
- Insights: substitution, decline and bundles are kept and fed by stock-outs instead of Sell-outs; lost sales use the selling price.
- The `day` module becomes the store's day (`openStore`); `simulate` runs a mini market day: deliveries with a cracked-egg tray and an expired yogurt, a day of POS sales, the Reorder list, draft orders, agent messages.
- The frontend session is told in its handoff file; the Staff "Bake plan" screen goes away and the Owner's "Plan" screen becomes "Reorder".

## Testing Decisions

- Same seams as before (one per layer, highest possible): S1 the store's full day on PGlite through `openStore` (and on Postgres with `TEST_POSTGRES_URL`); S2 algorithm entry points (`forecast`, `purchasing`, `insights`, `inspection`) with hand-computed worked examples; S3 database permissions as Staff; S4 vision reply parsing.
- Expected values are hand-computed literals. Worked examples: an item selling 20 a day with lead time 2 days, review 1 day, safety 10, stock 35, nothing on the way → need 20×3 + 10 − 35 = 35 → pack of 12 → order 36. A stock-out at 14:00 where 70% usually sells by 14:00 and 14 sold → demand 20.
- Tests for bakery-only behaviour are removed with the behaviour; tests for kept behaviour (receiving, Returns, Waste, permissions, auth, photos, negotiation, POS formats) are kept and adapted to the new names.
- `npm run check` gates every ticket; Postgres tests are run with `TEST_POSTGRES_URL` before a ticket touching SQL is closed.

## Out of Scope

Online marketplace orders (Shopee, Lazada) until the real store says it uses them; weighing scales and items sold by weight beyond a decimal quantity; loyalty and customer accounts; price changes and promotions engine; multi-store.

## Further Notes

Target store (Q41, supersedes Q38): a baking-supplies shop (cake tools, baking ingredients, packaging); the team has found the owner. Questionnaire: `../../../result/to-questionnaire-baking-shop-owner.md`. Decisions: `../../../result/grilling-log.md` Q34–Q38, ADR-0007, ADR-0008. The bakery spec (`../bake-day-mvp/spec.md`) is history from here on.
