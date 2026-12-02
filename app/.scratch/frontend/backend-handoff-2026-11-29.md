# Backend changes the Staff and Owner screens should pick up (2026-11-29)

From the backend session. These follow the Owner's decisions in `result/grilling-log.md` Q27–Q29 and
review round 3 (`result/reviews/2026-11-29-backend-r3.md`). The backend session does not edit
`src/app`, `src/ui` or `src/packages/screens`; please switch these calls yourself.

1. **Use-first list for Staff (Q27, review I5).** `screens/lib/staff.ts` reads
   `bakery.stock(OWNER).useFirst(...)`, and the Staff home page shows how much is left. Before and after a
   confirmed day, that gives a Recipe away. Use `bakery.stock(actor).expiringSoon({ today, withinDays })`
   instead. Staff may call it, and it returns `{ ingredientId, ingredient, unit, expiryDate, daysLeft }`
   with no quantity. Show the date and days left, never an amount.
2. **Stock after confirming (same reason).** `staff.ts` also reads `bakery.stock(OWNER).onHand()` after
   confirming. Use the `shortOf` names that `bakePlan(actor).confirm(...)` returns instead.
3. **Throw away a lot.** `stock(actor).waste({ ..., expiryDate })` now takes the expiry date of the lot
   being thrown away (from the `expiringSoon` row). Without it, Waste comes out of lots already expired
   that day.
4. **Sales for Staff (Q28).** Staff can no longer read `sales_lines.unit_price`.
   `sales(STAFF).daySummary` throws "Only the Owner sees revenue". Use `sales(actor).dayCounts(date)`,
   which returns sold, produced, left and soldOutAt without revenue.
5. **Usual daily amount (Q29).** Set it during setup with `bakePlan(OWNER).setUsual([{ productId, usualDaily }])`.
   History days before a product's first Bake Plan then use it as `produced`, with
   `producedIsEstimate: true`, and the Bake Plan reasons say so.
6. **Orders (review I2).** New: `orders(OWNER).markSent(id, { at })` (the AskSent tap) and `cancel(id)`.
   `suggest` returns `overdue`. `agent(OWNER).orderMessages({ today })` skips sent orders and orders whose
   day has passed. Closing a Delivery marks that Supplier's due orders `received`.
7. **Supabase (Q30).** `openPostgres({ url: process.env.DATABASE_URL })` from `db/index.ts` returns the same `Db` as
   `openDb()`. Use it in `src/app/demo-store.ts` (or the real store) when `DATABASE_URL` is set, so data survives
   on Vercel. The same day gives identical results on both (`day/tests/postgres.test.ts`). Setup notes:
   `result/research/2026-11-29-supabase-adapter.md`.
8. **Sign-in (Q18; review round 4, I8: a hand-typed `rp-role=owner` cookie opens the Owner pages).**
   `bakery.auth` has `signInOwner({ phone, password, at })`, `signInStaff({ userId, pin, at })`,
   `staffToPick()`, and for setup `setOwnerLogin` and `setStaffPin`. After signing in, put
   `signSession(actor, { secret: process.env.SESSION_SECRET, at, hours: 12 })` (from `auth/index.ts`) in an httpOnly,
   SameSite=Lax cookie. On every request, `verifySession(token, { secret, at: now })` returns the Actor or null.
   Never trust a role written in a cookie. The demo store can keep its role picker, but it should issue a signed token.
9. **Bake Plan reasons (Q23; round 4, I9).** `bakePlan(actor).confirm(date, { at, changes, reasons })`:
   `reasons` maps a product name to the reason the baker picked, and is kept in `bake_plans.change_reason`.
   `screens/lib/staff.ts` checks the reason but does not pass it on yet.
10. **POS import result (round 4, I4).** `importPosCsv` returns `skipped` and `unknownProducts`. The upload card
    unmounts after `router.refresh()`, so these are never seen, and the upload cannot be done again. Keep the
    result on screen, and keep an "Upload again" link.
11. **Round 5 (backend, 2026-11-29).**
    - `receiving(actor).removeLine(lineId)` removes a line that was read wrongly, as long as it is unconfirmed and on an
      open Delivery (review r5 I-1). `confirmLine(id, { deliveredQuantity })` already takes the count typed by hand,
      so add an "Other…" number box next to the choices.
    - Reasons (I-2): `screens/lib/staff.ts:63` still calls `confirm(today, { at, changes })` without `reasons`. Pass
      `reasons: { [product]: reason }` so the reason is kept in `bake_plans.change_reason`.
    - Photos (I-5): `photos/index.ts` provides `diskPhotos({ dir })` and `supabasePhotos({ url, serviceKey, bucket })`.
      Call `save({ dataUri, takenAt, kind })` and store the returned ref as the photo's `ref`. For a Return claim, call
      `link(ref, { days: 7 })` and then `agent(OWNER).returnMessage(id, { at, photoLink })`.
    - POS (I-6): `sales(OWNER).importPosCsv(csv, { columns: {...}, dates: "dmy" })` reads a shop's own column
      names, DD/MM/YYYY dates, RM amounts and a line total instead of a unit price, and it reads semicolon files.
      Save the format once per shop.
12. **Round 6 (backend, 2026-11-29).**
    - Sessions: when you resolve the cookie on a request, use `await bakery.auth.currentActor(token, { secret, at })`
      instead of bare `verifySession`. `signInOwner` and `signInStaff` now also return `userId` and `sessionVersion`;
      pass that whole object to `signSession`. After that, changing a PIN or password ends the person's old sessions.
    - Missing POS days: `sales(OWNER).datesWithSales({ from, to })` lists the days that have imported receipts. Show the
      Owner the days in between that have none, with an "Upload that day" link. The Bake Plan already leaves those days
      out and says so in its reasons.
    - `importPosCsv` returns `changedReceipts`: show "N receipts changed in the POS since they were imported" and let
      the Owner decide what to do.
    - `PosFormat.columns.time` takes a separate time column; `dates: "dmy"` also reads `02/12/26` and `3:15 PM`.
    - Mojibake: `src/packages/screens/lib/receiving.ts` has mojibake in its comments (lines 23, 42, 180). It is the one
      file excused by the ratchet in `day/tests/review-round6.test.ts`. Repair it, then take it off `KNOWN_BROKEN`.
13. **Round 7 (backend, 2026-11-29).**
    - Expired on arrival (I-7): when a label is before arrival, set the default Reject to the whole delivered
      quantity, and keep a date field on the Labels step. `setExpiry` with the corrected date gives the line back its
      earlier status. The goods photo no longer turns an expired line into accept.
    - Delivered quantity (I-10, the same as round 6 I-1): add the "Other…" number box. `confirmLine({ deliveredQuantity })`
      takes it. Add "Not on the truck", which calls `removeLine` (lines the AI saw as spoiled are refused).
    - POS: grouped exports (rows with no receipt number) and discount lines now import. Rows with no product come back
      in `skipped`. Show both.
    - `readInvoice` puts a line with an unbelievable quantity in `skipped` and leaves its quantity empty: ask Staff to
      count it.
14. **PIVOT (2026-12-01, grilling-log Q37): the user is a small general retailer (a mini market), not a bakery.**
    Read `.scratch/retail-pivot/spec.md` and `tickets.md`. The backend is changing to match:
    - Recipes, Bake Plan and production go away: the Staff "Bake plan" screen and confirm flow will lose their backend.
    - The Owner's "Plan" screen becomes a "Reorder" list (what will run out before the next delivery, how many to order).
    - A product is the stock item; POS sales reduce stock; "Sell-out" becomes "Stock-out".
    - Receiving, Returns, Waste, the use-first list, orders, messages and sign-in stay.
    - New: the AI agent negotiates within the Owner's limits over WhatsApp (ADR-0007); after the Owner taps "Order",
      payment is a DuitNow hand-off and transport is "the Supplier delivers" or a booked Lalamove van (ADR-0008).
    Hold off on new bakery-specific UI work. Each ticket lists the API changes it makes when it lands.
15. **Retail APIs now available (expand phase, 2026-12-01).** The bakery APIs still work alongside them.
    - `bakery.catalog(OWNER).addProduct({ name, unit, packSize, sellingPrice, supplierId, safetyStock })` returns
      `{ productId, stockItemId }`. `catalog(actor).list()` lists the products.
    - The POS import now moves stock for retail products; the result has `oversold: string[]` (the till sold more than
      the shelf held). `dayCounts` and `daySummary` return `produced` = the day's stock (opening + received) and
      `soldOutAt` = the stock-out time.
    - `planning(OWNER).reorder({ date })` builds the Reorder list as draft orders per Supplier. Each order delivers after
      its Supplier's `lead_days`, and the lines carry their explanation. This is the retail "Plan" screen.
