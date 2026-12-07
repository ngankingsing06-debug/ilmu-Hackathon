# Less waste: a clearance set may pass the set limit but never cost, and only "fewer thrown than expected" counts as saved

Status: accepted 2026-12-07 (the user approved design v6, `pic/stockvia-shop-9-trust-and-waste.png`, screens 48–52; ticket real-shop/20). Review history: `result/reviews/2026-12-07-trust-waste-design.md`. Research: `result/research/2026-12-07-food-banks-and-waste-factors.md`.

A batch is one stock item and one expiry date. Stock was already tracked per batch: the ledger's lots are replayed first-expired-first-out (`stock/lib/lots.ts`); a donation now names its batch, as Waste does.

- **In order, in code** (`waste/lib/rules.ts`):
  - From 4 days before the date, an item that sells (at usual sales at least one would go before the date) gets a clearance: every pack of that date at one price, 20% off rounded up to 10 sen, always above what the shop paid for the batch.
  - From 5 days, an item that would not clear by price (none would go at usual sales), or whose clearance price cannot stay above cost, gets a clearance set with a partner from the basket pairs (ticket 10) and a donation.
  - A donation only while 3 or more days remain and the food bank can still collect (its days needed before the date, 6 pm).
  - Goods sell through their date. The day after, Staff pull them and record them thrown away. Nothing past its date is offered for sale, a set or a donation; the database refuses a donation movement or a rescue started after the date.
- **The web-sets exception.** A clearance set may take more off than the Owner's set limit (5% by default). It never goes below the two items' cost: checked in `web-sets` and by the table (`web_sets_clearance_never_below_cost`). It is on the shop page only through the near item's date: the view hides it the day after, Stockvia takes it off the Owner's list, and an online order line for it is refused after the date.
- **What counts as saved.** Fewer thrown than expected = what the forecast expected left on the date (taken when the Owner first acted on the batch) minus what was thrown (anything still on the shelf after the date counts as thrown). A donation counts first, then the clearance or the set it came from. Clearance sales are reported apart and never counted whole; "would have sold at full price anyway" is shown beside them. RM is what the shop paid, not profit.
- **CO2e** is not shown until a factor that fits Malaysia is chosen and cited (research §2); the ESG export leaves the column empty and says why.

## Why

A clearance set that has to stay within 5% cannot move a slow chilled item: the design's cream set needs 16% off. Cost, not the set limit, is the line the Owner cares about. Counting every clearance sale as saved would overstate the result (round 4 of the design review): some of those packs would have sold at full price anyway.

## Consequences

- Migration 0047: the `donated` stock movement, `web_sets.clearance`, `items_cost` and `sell_until`, the published view's date filter, the trigger on online order lines, `food_banks`, `waste_rescues` and `waste_dismissals` (Owner only).
- The clearance and set keys (CLR-…) are added in the POS by the Owner; Stockvia does not write to the POS. A sale rung on such a key, when the POS has it as its own item, is counted against the batch.
- The thresholds (4, 5, 3 days, 20% off) are constants in code. The real shop still has to confirm them.

## Amended 2026-12-07 (code review round 1)

- **Saved is counted once the batch is over.** Before the day after its date nothing counts as fewer thrown: screen 50 says "Not over yet". Fewer thrown is the sum of its parts (donation + clearance + set), so screen 50 and the month's card (51) always agree. In a donation batch, better full-price sales than expected are no one's credit.
- **One way per batch at a time.** A clearance, a set, or a donation waiting for its pickup keeps the others off the same batch; checked in code and by a trigger (migration 0049). A donation once recorded puts what was not taken back on the list.
- **A pickup may be recorded late.** A donation offered before the date can be recorded after it. The donated movement is dated when it left: Staff's Handed over tap, else the recording time but no later than the pickup time. Staff are not told to pull packs already handed over.
- A clearance set may leave the shop nothing over cost (never below); its words say "never below cost", not "above cost".

## Amended 2026-12-07 (code review round 2)

- **Whether an item sells is fixed, not daily.** An item sells when at usual sales at least 1 goes over the 4 clearance days (`SELLS_OVER_CLEARANCE`). One that sells waits for its clearance from 4 days and is offered no set or donation before; one that does not sell (or whose clearance cannot stay above cost) gets a set and a donation from 5 days. So a batch is never offered a clearance one day and a set the next (cream at 1 a week never sells; butter at 2 a week always does), and a donation is refused for an item that is expected to sell.
- **Donated ✓ counts once.** Recording claims the waiting donation first (`recorded_at is null`); a second tap at the same time changes nothing.
- **The ESG CSV** prefixes a cell that starts with = + - @ with ' so a spreadsheet does not run it as a formula (names come from the POS).
