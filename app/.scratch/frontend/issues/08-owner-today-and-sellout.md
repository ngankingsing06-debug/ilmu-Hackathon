# 08: Owner Today, POS upload and Sell-out card

**What to build:** The Owner sees exceptions first (Return to send with window, today's checks, Sell-outs), then sales and waste; can upload today's POS CSV; opens a Sell-out card with estimated real demand and its formula.

**Blocked by:** 02

**Status:** done

- [x] Today as `pic/04` screen 1 with real backend data (`ownerScreens.today()`; route `src/app/owner/page.tsx`)
- [x] CSV upload through `sales.importPosCsv`; failure shows `POS not synced · Upload CSV` (chip in the header until today's sales are in; a wrong file is refused in words; skipped rows are listed)
- [x] Sell-out card as `pic/04` screen 2 (`/owner/sell-out/[product]?date=`)
- [x] Bundle / Slowing down not built (P1 pending user)
- [x] `npm run check` green; app run and the flow walked as the user would (375×812, screenshots below)

## Done (2026-11-29)

Seam tests: `src/packages/screens/tests/owner-today.test.ts` (8). e2e: `e2e/demo.spec.ts` "Owner evening …" (shared with 09).

### Differences from the design
- **Sell-outs fall back to the last 7 days.** The demo day (Mon 30 Nov) has no early Sell-out (Kaya roll sells out on Tuesdays), so the card is titled "Sold out early · last 7 days" and shows Tue 24 Nov. Today's Sell-outs show first whenever there are any. Without this, the demo's Sell-out card would never be reachable.
- **Sales are hidden until the POS is synced** (interaction-design §5: "不显示过时的数字"): the Sales card shows "—  waiting for the POS". "308 of 323 sold" needs today's production confirmed by Staff; otherwise it says "216 sold".
- **Demo button "Use the sample bakery's export"** next to "Upload POS export (CSV)": judges have no CSV file. Not in the mockup.
- Upload asks no "Replace 30 Nov?" question: the backend already ignores receipts it has seen (duplicates are counted and reported).
- Importing today's sales plans tomorrow again, unless the Owner has already changed tomorrow's plan.
- Waste card: "RM x · N unsold · M thrown away". "4 loaves" (unsold by product type) is not shown.
- Sell-out chart: today's line stops at the Sell-out; the usual line is the mean share sold by each half hour on the same weekdays that did not sell out (`forecast.shareSoldBy`). Points every 30 min.
- "Customers switched to" comes from `insights.report().substitutions` (8 weeks), not from the one day.

### Backend gaps (worked around in `screens`, not fixed)
- No API for Recipes, pack sizes or supplier price lists: `screens/index.ts readCosts()` reads them once with SQL as the Owner (Owner screens only).
- "Returned on delivery" is not stored on `supplier_returns` (`returned_on_delivery` gap, already in the handoff): the screens layer finds it from the receiving memory (`returnMethods`), so it is lost on a server restart. Such Returns are kept out of "Return to send".
- Today's checks counts closed Deliveries in the screens' receiving memory (no "deliveries of today" API).
- **Staff changes (r5, handoff 9):** `bakePlan().get` returns neither `change_reason` nor `confirmed_by`, so `screens/index.ts bakeChanges()` reads `bake_plans` as the Owner (Owner screens only) and Owner Today lists product, plan → baked, reason, who.

### Front-end review r5 (2026-11-29)
- Order: Return / Returned on delivery → Today's checks → Staff changes → POS card → Sell-outs → numbers → evening card (exceptions first, nit 3).
- POS card stays after syncing: the last import result (receipts, lines, already in, skipped rows, products not on the list) is kept in `OwnerMemory.lastPosImport` and shown with "Upload again" (handoff 10).
- The evening card becomes "All sent · tomorrow is set" (or "Messages done", when some were skipped) with the counts, once every message is sent or skipped (`OwnerToday.evening`).
- Header chip is "POS not synced" (was "· Upload CSV") and the subtitle stays on one line at 375 px (nit 10).

