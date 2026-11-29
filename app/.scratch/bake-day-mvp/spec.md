Status: ready-for-agent

# Spec: one full bakery day (backend MVP)

## Problem Statement

A small bakery runs three daily decisions on memory: how much of today's Delivery is usable (and what to send back), how many of each product to bake tomorrow, and which ingredients to buy. Bad goods go unreturned because there is no evidence; products that Sell-out by noon go unnoticed; the Owner re-does the same arithmetic every night.

## Solution

A backend that runs the bakery's day end to end, with the frontend added later by another session:
receiving with AI photo inspection and Staff confirmation → a stock ledger fed only by Accepted Quantity → POS Sales Receipts → Bake Plan confirmation that consumes ingredients by Recipe → a nightly forecast and Bake Plan → purchase suggestions → order, negotiation and Return messages that the AI agent prepares and the Owner sends from WhatsApp. A demo bakery and a `simulate` script prove the whole day runs.

## User Stories

1. As Staff, I want to photograph the supplier invoice, so that the Delivery lines (item, quantity, unit price) fill in by themselves.
2. As Staff, I want to photograph the goods, so that the AI marks each ingredient fresh, questionable or spoiled with the defects it saw.
3. As Staff, I want anything the AI is unsure about put into Needs Inspection, so that I check it myself before it counts as stock.
4. As Staff, I want to confirm or override every AI verdict, so that the final call is always a person's.
5. As Staff, I want to enter the Rejected Quantity of a line, so that Accepted Quantity = delivered − rejected is recorded.
6. As the Owner, I want only Accepted Quantity to enter stock, so that tomorrow's plan never counts bad goods.
7. As Staff, I want to photograph the expiry label, so that the expiry date is recorded without typing.
8. As the Owner, I want a use-first list of ingredients close to expiry, so that less becomes Waste.
9. As the Owner, I want a rejection to create a Return draft with photo, quantity, Delivery and remedy, so that I can claim it from the Supplier.
10. As the Owner, I want no Return suggested after the Supplier's return window, so that I don't send claims they will refuse.
11. As the Owner, I want to update a Return's status (requested, replied, replaced, refunded/credited, refused), so that I know what is still owed.
12. As Staff, I want ingredients that went bad in the shop recorded as Waste, not Return, so that the Supplier isn't blamed for our storage.
13. As the Owner, I want POS Sales Receipts imported with their line items and times, so that sales need no extra typing.
14. As the Owner, I want each product's sold, left (= produced − sold) and best sellers for the day, so that I see the day at a glance.
15. As the Owner, I want the Sell-out time of each product inferred from its last sale, so that I know what ran out and when.
16. As a baker, I want to tap "done as planned" on today's Bake Plan and change only items that differ, so that production is recorded with almost no effort.
17. As the Owner, I want confirmed production to consume ingredients by Recipe, so that stock falls when we bake, not when we sell, and nothing is deducted twice.
18. As the Owner, I want true demand estimated on Sell-out days (sold ÷ usual share sold by that time), so that early sell-outs don't drag the forecast down.
19. As the Owner, I want tomorrow's forecast from the median of the last 4–8 same weekdays × trend (capped 0.8–1.2) × festive factor, so that the plan follows real patterns.
20. As the Owner, I want more baked only when a product sold out early on at least 3 of the last 4 same weekdays, at most +10–20% per step, with the evidence shown, so that one lucky day doesn't change the plan.
21. As the Owner, I want tomorrow's Bake Plan with a reason per product, so that I can trust or override it.
22. As the Owner, I want Substitution detected (B sells faster after A sells out, repeated over days), so that I know which demand I lose.
23. As the Owner, I want products in long-term decline flagged (last 4 weeks vs previous 4, down > 15%, not explained by sell-outs), so that I can rethink them.
24. As the Owner, I want frequently-bought-together pairs (support ≥ 2%, lift ≥ 1.5), so that I can run bundle promotions.
25. As the Owner, I want a purchase suggestion = need until next delivery + buffer − usable stock − incoming, rounded up to pack size, so that I order the right amount.
26. As the Owner, I want suggestions grouped into one draft purchase order per Supplier, editable, with totals updating, so that I adjust before sending.
27. As the Owner, I want to record payment status (paid, unpaid, monthly terms, due date) without the system moving money, so that I know what I owe.
28. As the Owner, I want the agent to draft each order message, so that I send it in one tap.
29. As the Owner, I want negotiation messages drafted only for Suppliers that are not Contract Suppliers, using past prices as evidence, so that contracts are respected.
30. As the Owner, I want every message to open WhatsApp pre-filled and never be sent by the system, so that nothing goes out without me.
31. As Staff, I must not be able to read Recipes, costs or prices, even by calling the backend directly, so that the Owner's trade secrets stay private.
32. As the team, we want a demo bakery with weeks of realistic sales and a script that runs a full day, so that we can demo and test before the real bakery's data arrives.
33. As the team, we want the real ILMU vision API used when a key is set and a mock otherwise, so that development never blocks on the key.

## Implementation Decisions

- Modules are flat deep modules under the packages root, one folder each, enforced by dependency-cruiser: `db`, `vision`, `inspection`, `receiving`, `stock`, `returns`, `sales`, `bake-plan`, `forecast`, `insights`, `purchasing`, `agent`, `demo-bakery`, `day`. `day` is the top-level module the API and `simulate` call; feature modules never import `day`.
- Database: Postgres SQL migrations (shared by PGlite locally and Supabase later). IDs `bigint generated always as identity`, money `numeric(12,2)`, quantities `numeric(12,3)`, times `timestamptz`, enums as `text` + check, every FK indexed (Supabase rules in `skills/backend/`).
- Permissions: every transaction switches to the Actor's database role (`rotipilot_owner` | `rotipilot_staff`), the way Supabase's authenticator does. (Corrected 2026-11-29: an earlier version said the app connects as a non-superuser; the connection is the superuser that switches role, so the trust boundary is that users never send SQL, and a Session refuses any statement that changes role or session identity.) `recipes` are protected by RLS (enabled + forced); prices by column grants. Staff never read or write the stock ledger, Returns or production rows directly: they confirm production, close a Delivery and record Waste only through security-definer functions with a pinned search_path (migration 0005). Confirmed production and closed Deliveries are immutable (triggers).
- Review round 1 (2026-11-29, migration 0006). Production is confirmed on its own day, in bakery time. The Owner corrects a mistyped number through `correct_production`; a reason is required, and the correction is kept in `production_corrections`. Confirming production returns the names of ingredients now below zero. Invoices tolerate re-reads, negative lines, foreign units and ingredient aliases, and each closed invoice price becomes a `supplier_prices` row. Each goods photo speaks only for the items it shows, and a worse verdict wins. The POS import skips and reports rows it cannot count. Purchase suggestions report what stock cannot cover before the delivery arrives. Insights compute the units and RM lost to an early Sell-out.
- Review round 2 (2026-11-29, migration 0007). Invoice items match an ingredient only as its name or alias plus size, grade or packaging words; a line in a foreign unit keeps neither quantity nor price. A goods photo is asked about by the Delivery's names, matched singular or plural and by alias; items no line matches are reported and the photo is kept as evidence. Goods expired before they arrived become a suggested rejection. Stock used beyond what arrived is paid back by the next lot, so lots always add up to on-hand stock. One set of draft orders a night; planned days still to bake before the window take stock first. A POS receipt is imported whole or not at all. An empty Delivery cannot be closed.
- Review round 3 (2026-11-29, migration 0008). Waste comes out of the lot it names (by expiry date), otherwise out of lots already expired that day. After the Owner's OK an order is marked sent (no new message), received (by the Supplier's next closed Delivery due by then) or cancelled; orders past their day that never came are reported as overdue, not counted as on the way; messages skip orders whose day has passed. A POS receipt imported before gets the lines of products added since; a date that does not exist or a quantity over 100 000 skips the row. Goods counted in pcs take whole numbers only.
- Owner decisions (2026-11-29, migration 0009, grilling-log Q27–Q29). Staff see the use-first list by date only (`Stock.expiringSoon`, no quantities). Staff see units sold, never money (`Sales.dayCounts`; no access to `sales_lines.unit_price`; `daySummary` is Owner only). The Owner enters each product's usual daily amount (`BakePlan.setUsual`); days before its first Bake Plan use it as an estimated production (`producedIsEstimate`), and the Bake Plan reasons say so.
- Supabase (2026-11-29, migration 0010, grilling-log Q30). `openPostgres({ url })` runs the same migrations and Sessions on a Postgres server whose connection user is not a superuser; it becomes a member of the app roles. Supabase's API roles (`anon`, `authenticated`) and PUBLIC are granted nothing; `db/tests/grants.test.ts` always checks PUBLIC, and `day/tests/postgres.test.ts` (run with `TEST_POSTGRES_URL`) checks that a full day is identical to PGlite.
- Review round 4 (2026-11-29, migrations 0011–0012). Migrations ship as a generated TypeScript module (`npm run migrations:bundle`; a test fails when it is stale). A POS receipt is its number on its day. A Delivery receives the Supplier's earliest open order whose every item it brought, early or late. Waste locks the ingredient row, so concurrent Waste cannot exceed stock (checked on Postgres), and a named lot must exist. A reading of fresh with defective items counted, or more defective than seen, goes to a person. Lost sales in RM are Owner only. The baker's change reasons are kept. Sign-in: `auth` module (Owner phone + password, Staff PIN, lockout, signed session tokens).
- Review round 5 (2026-11-29, migration 0013). Purchase suggestions take an advisory lock (one set of drafts even when run at once). A sign-in try is counted in one statement before the secret is checked, so concurrent tries all count. ILMU replies with small slips (null text, capitalised status, numbers as text, a percentage confidence) are normalised; the verdict rules stay cautious. Quantities are rounded to 3 decimals before the delivered = accepted + rejected check. A wrongly read Delivery line can be removed before it is confirmed. Corrections are capped at 100 000. The POS import takes a per-shop format (column names, DD/MM/YYYY, RM amounts, line totals, semicolons) and digits-only quantities. The `photos` module keeps evidence photos (disk or Supabase Storage) and a Return claim can carry a signed photo link.
- Review round 6 (2026-11-29, migration 0014). A day with no POS import is unknown, not zero sales: the forecast leaves it out of the median, compares trend windows per day with sales, and reaches one week further back for evidence; the reason names the day (`Sales.datesWithSales`). POS formats also take quantities like 2.00, 12-hour times, two-digit years, a separate time column and product names with extra spaces; a receipt changed in the POS since import is reported (`changedReceipts`), not overwritten. An expiry date typed again correctly gives back the line's earlier status. A line the AI saw as spoiled cannot be removed. Changing a PIN or password ends that person's sessions (`Auth.currentActor`); the Owner's phone may be typed with +, spaces or dashes. Photos are checked by their bytes. A ratchet test fails on mojibake in any new source file.
- Review round 7 (2026-11-29, migration 0015). Declines are compared per day with sales (a missing week invents none). POS rows without a receipt number belong to the receipt above; a row without a product is reported; lines that are not the bakery's products (discounts, drinks) never hold a receipt back. Confirming a day locks its rows (Postgres: production and stock stay equal). An overall verdict that no item explains goes to a person. An unbelievable invoice quantity is left for Staff to count. An expired-on-arrival line stays a suggested rejection. Phone numbers may start with 0. Waste in pcs is whole; change reasons are at most 500 characters.
- Stock is a ledger of movements (received, consumed, waste, adjustment). On-hand = sum of movements. Consumption is written once, from confirmed production × Recipe. Sales never move ingredient stock.
- Vision: one interface `inspectPhoto(task, image)` for tasks `invoice | condition | expiry`, two adapters: ILMU (OpenAI-compatible, JSON mode, `ilmu-mini-v3.3` default) and a mock returning scripted results. Replies are stripped of markdown fences and validated with zod; invalid → one retry → Needs Inspection.
- Inspection rules (starting values from proposal §6.4): fresh & confidence ≥ 0.7 → accepted by default; questionable, confidence < 0.7, or hidden_or_unclear non-empty → Needs Inspection; spoiled → suggested rejection. Staff confirmation is required to close a line.
- Forecast and insights compute every number in code; ILMU only rewords explanations (not in this MVP's tests).
- Agent prepares messages and `https://wa.me/<number>?text=` links; there is no send function anywhere in the code.
- Payment is a status field on purchase orders; there is no payment integration.

## Testing Decisions

- Test only through module entry points (enforced by the boundary lint). Expected values come from the proposal's worked examples or hand-computed literals, never recomputed the way the code does.
- Seams (agreed 2026-11-28):
  - S1 `day`: full-day integration on in-memory PGlite with the mock vision adapter.
  - S2 algorithm entry points of `forecast`, `purchasing`, `sales`, `insights`, `inspection`: worked examples (kaya roll 35 ÷ 0.7 = 50; flour 38 + 5 − 12 = 31 kg → 2 × 25 kg bags).
  - S3 `db` permissions: as Staff, reading Recipes and prices returns nothing.
  - S4 `vision` parsing: recorded ILMU-like replies with fences and broken JSON.
- `npm run check` (typecheck + boundaries + tests) gates every ticket.

## Out of Scope

UI (another session), real payment, logistics and autonomous negotiation (ADR-0003), cameras on customers (ADR-0005), installed hardware (ADR-0001), model training (ADR-0002), the "customer asked for a sold-out item" button, Supabase deployment itself (the adapter exists; the account does not yet), LLM-written explanations.

## Further Notes

Domain language: `../result/GLOSSARY.md`. Decisions: `../result/docs/adr/`. Formulas: `../result/企划书.md` §6–§7. Prompts proven in `../result/prototypes/cv-eval/eval.py`.
