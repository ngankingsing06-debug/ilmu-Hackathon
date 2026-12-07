# A Supplier the Owner allows may be ordered from without the Yes, within a per-order and a weekly cap (amends ADR-0010 and ADR-0012)

Status: proposed 2026-12-07. Grilling-log Q54 (the user): build the trust ladder (ticket 19). Design: `pic/stockvia-shop-9-trust-and-waste.png`, screens 44–47, 52 and 53; reviews in `result/reviews/2026-12-07-trust-waste-design.md`. The design waits for the user's approval; this ADR becomes accepted with it.

ADR-0012 says the Owner's Yes is needed before any order. ADR-0010 has a ladder that only earns sending rights. This ADR lets the ladder's top step place orders, under these rules:

- **Earned per Supplier.** One reply is one reading. A reading counts when the Owner says Yes to it unchanged, or confirms a held reading unchanged. "Stockvia read it wrong" puts the Supplier back to 0. Asking for a better price, or saying No, changes nothing. After 5 in a row the Owner may allow that Supplier with one tap, and may stop it at any time. Only a Supplier on a channel Stockvia can send on by itself can be allowed (Telegram today; WhatsApp Business once that adapter is connected), never one whose messages the Owner sends by hand. Stopping a Supplier keeps its count.
- **Only the round's best offer.** An allowed Supplier's offer is ordered without the Yes only when the round is closed (every Supplier asked has replied, or 12 shop hours have passed since asking, the same clock as reminders) and that Supplier is the round's recommendation for those lines (lowest total with delivery). So price comparison is never skipped.
- **Only a clean order.** Every line was agreed within the Owner's limits and none was held. One held line and the whole order waits, as the code does today.
- **Two caps.**
  - The order is at most the Owner's limit for one order (`agent_settings.max_order_total`).
  - All of Stockvia's own orders in the week, across all Suppliers, stay under one weekly total (default RM 1,500, set in Manage → Limits).
  - The week runs Monday to Sunday.
  - Over either cap, the order is held with the reason, as the code holds `order_limit` today; the Owner can tap "Yes, order anyway".
- **Checked on arrival.**
  - At booking-in, a delivery that differs from the order shows three things side by side: what the Supplier wrote (W), what Stockvia read and ordered (R), and the delivery note (D).
  - D = W but not R: Stockvia read it wrong, and the Supplier goes back to 0 (pre-selected). R = W but not D: the Supplier changed it or sent less, and the count is kept (pre-selected). The Owner confirms.
  - A delivery that matches the order counts as one more reading. Each of the three cases is a test in ticket 19.
  - Every 5th order still asks for the Yes.
- **Stop switch.** Off: nothing goes out. When it is turned back on, the Owner sees each order that waited and chooses Send or Cancel; nothing queued goes out by itself. Stopping one Supplier also covers rounds already being negotiated.
- **After an auto order.** "Read wrong" and "Cancel order" prepare a message to the Supplier; Stockvia sends it on Telegram when the Owner taps Send.
- Payment stays as today: the bank app, then Billplz once it is approved (no DuitNow transfer API for merchants).

## Why

The Owner's most frequent tap is the Yes on an order the agent already got right. A track record per Supplier, visible as a count, lost on one mistake, capped in RM per order and per week, and checked against each delivery, removes that tap where it has been earned. It keeps the two things an Owner fears: a wrong order, and a Supplier chosen without comparing.

## Consequences

- ADR-0012's "the Yes before any order" now holds for every Supplier the Owner has not allowed, and for every order outside these rules.
- New:
  - a per-Supplier ladder state (count, allowed, last check);
  - a weekly cap setting;
  - "read wrong" vs "Supplier changed" at booking-in;
  - an event for an order placed without the Yes (the shift report shows it);
  - a migration (number 0045 or later);
  - the stop switch's release changes: today `supplier-chat` `releasePaused()` sends what waited as soon as it is turned on; it must instead list each waiting order and message for Send or Cancel, and its tests change with it;
  - the delivery check at booking-in is an Owner screen (design screen 53): what the Supplier wrote beside the delivery note, then "Stockvia read it wrong" or "they changed it or sent less".
- GLOSSARY "Autonomy Ladder" is updated to these rules.
- The WhatsApp Business adapter in ticket 19 is a messaging port adapter (ADR-0012); it does not change these rules.

## Implementation (ticket 19, 2026-12-07)

Built in `app/` with design v6 approved: package `trust-ladder` (count, allow, stop, the rules `mayOrderAlone`, `roundClosed`, `deliveryVerdict`, `weekOf`), migration 0046 (`supplier_trust`, `delivery_checks`, `agent_settings.weekly_order_cap`, `purchase_orders.placed_by`, `round_suppliers.counted`, `paused_messages.cancelled_at`), `negotiation-loop` `autoOrder` / `readWrong` / `cancelOrder`, `supplier-chat` `waiting` / `releasePaused(id)` / `cancelPaused(id)` in place of the old release-everything, and the WhatsApp Business adapter in `connections` (webhook `/api/hooks/whatsapp`). Choices the ADR left open, as built:

- "Best offer" compares unit prices per line; delivery fees are not kept per round yet. A tie counts as best.
- Without a per-order limit set, nothing is ordered without the Yes (the Owner is asked to set one).
- Orders without the Yes go only in shop hours (9:00–19:00); a round that closes at night is decided at the next morning's run.
- Each Supplier's part of a round counts once (`round_suppliers.counted`): a later "read wrong" still resets it.
- Typing a different price on a held reading counts as "read wrong"; typing where Stockvia read nothing counts nothing.
- On the delivery check, W is read again from the Supplier's messages by Stockvia's own code reader, independent of the reading the order used; the order's price is corrected to D only while no payment exists for it.
- Turning automatic sending back on still lets transport and payouts that waited continue (they are not Supplier messages); every Supplier message waits for Send or Cancel.

Code review round 1 (2026-12-07), as fixed:

- The delivery check is only for an order booked in (its delivery signed) and not cancelled, once. D is the delivery note's price read at receiving (`delivery_lines.unit_price`); without one the Owner types it, and the order's own price is never taken for D.
- A matching delivery counts one more only for an order Stockvia placed without the Yes. An order the Owner said Yes to was counted by that Yes; its delivery check can still reset ("read wrong") or keep the count ("changed"), but adds nothing.
- The message a check makes ready is made again from the kept verdicts, so the page after Confirm still offers it to send.
- A bound Telegram chat counts as a channel Stockvia sends on itself only while the bot is connected.
- An order placed without the Yes that is cancelled (by "Cancel order", or with its waiting message) no longer counts toward the 5th-order Yes; one cancelled with its waiting message leaves the round as declined.
- The weekly total is checked again inside the placement, under one advisory lock, so two runs cannot both pass it.
- WhatsApp: every message of a batched webhook is kept (each once by its id); Supplier numbers are compared and sent to as WhatsApp writes them (a local leading 0 as 60, also on the setup sheet); a message too long for the template's one variable is not cut but prepared for the Owner.

Code review round 2 (2026-12-07), as fixed:

- **User decision (item 8):** an order agreed with an allowed Supplier while the stop switch is off is never placed by itself, also after the switch is turned back on. When the order is agreed, the switch is read and kept with it (`round_suppliers.hold_values.agreedWhileStopped`); the next hourly run holds it (`agreed_while_stopped`, "Agreed while Stockvia was stopped: it waits for your Yes") for the Owner's "Yes, order anyway". An order agreed again after the switch is on (a new reply re-decides it) and every order agreed while it is on is placed as before.
- W on the delivery check: when Stockvia's own reader finds no price in their words, W is the price the order was agreed on (`round_offers.offer`, else `first_offer`); the Owner can correct W on screen 53 before choosing. "Read wrong" is refused when D equals the order's price, or when D does not equal W.
- A second confirm of the same check, also at the same time, says "This delivery is checked already". The check's date on Suppliers (44) is the delivery's date, not the check's. A line without an ordered price is left out of the check.
- An allowed Supplier whose channel fell back to the Owner sending by hand (Telegram disconnected) shows "Allowed, waiting for Telegram", not "Orders by itself".
- One order that cannot be placed in an hourly run (they wrote again, a change at the same time) is logged and left for the Owner; the run goes on with the others.
