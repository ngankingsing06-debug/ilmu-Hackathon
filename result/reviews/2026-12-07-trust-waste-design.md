# Review: trust ladder (ticket 19) and less waste (ticket 20) designs, screens 44–51, 2026-12-07

Deliverable: `result/prototypes/customer-shop/trust-waste.html`, rendered as `pic/stockvia-shop-9-trust-and-waste.png`. Research: `result/research/2026-12-07-food-banks-and-waste-factors.md`.

## Round 1: not passed, 69/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-trust-waste-design-r1/`.

| Criterion | Score |
|---|---|
| Working product | 28/40 |
| Real-world usefulness | 20/30 |
| Creativity | 14/20 |
| Demo | 7/10 |

Important:
1. No check after promotion, so "one correction resets" could never fire.
2. A partial hold: screen 45 said "wait", but screen 46 auto-ordered B while B's cocoa was held (the code holds the whole order).
3. No way to undo or flag an auto order once it is sent.
4. Stop switch and demotion: what happens to queued and in-progress orders was undefined (the code queues them and sends them when switched back on).
5. The set was below cost (29.30 > 27.90), and the existing set rule (POS key, 5% cap) was bypassed.
6. "Saved" was overstated: 9 counted, but only 5 would have been left.
7. A markdown cannot be done at the counter POS; batches of one SKU mix.
8. The donation timing broke the research rule (≥3 days); Food Aid was preselected with no number known; no "took part" branch.
9. The two features contradicted each other: 24 butter auto-ordered while butter was being cleared.
10. Only a per-order cap, with no weekly total.

Nits:
- how readings are counted (wrong vs counter-offer, No);
- customer-side expiry display;
- numbers did not agree (D 3 vs 4, A's total, a November line, gross vs net kg);
- buttons 42 px, chips 11 px, a toggle with no text;
- no link from 51 to 50; the dead-end held card;
- GLOSSARY "Autonomy Ladder" is out of date;
- the legal meaning of date marks was not researched.

## Fixes after round 1 (v2)

The v1 board is archived in `pic/archive-trust-waste-v1/`.

1. **Check after promotion**: each auto order is checked against the delivery note at booking-in; a mismatch counts as "read wrong" and puts the Supplier back to 0. Every 5th order still asks the Yes. Screen 44 shows "Last check: delivery of Thu 3 Dec matched its order ✓".
2. **One held line and the whole order waits** (as in the code), on screens 45, 46 and 47. B's auto order has no held line; the held cocoa card is Supplier C's, and its whole order waits.
3. **"Read wrong" and "Cancel order"** on an auto order: each prepares a message to the Supplier for the Owner to send; "Read wrong" also puts B back to 0.
4. **Stop switch**: "Off: nothing goes out. When you turn it on again, you see each order that waited and choose Send or Cancel". Demotion covers rounds being negotiated.
5. **Clearance set** at RM 31.90 shows its cost (RM 29.30) and what is kept (RM 2.60). The note: a clearance set may go deeper than the usual 5% set discount, never below cost.
6. **Saved counts only what would have been left**: a clearance key for just those 5. Screen 50 has 24 = 16 + 5 + 3, saved 5 (RM 38.00), wasted 3, and the price given up (RM 8.00). Screen 51 says "at what you paid (not profit)".
7. **The counter POS**: a clearance POS key "CLR Butter 250 g", with 5 labels, also on the shop page with its date. The per-batch split is labelled first-expired-first-out.
8. **Donation**:
   - the Owner adds a food bank once (name, WhatsApp typed by them, days they need);
   - the pickup deadline is worked back from those days;
   - the rule is "only while at least 3 days remain";
   - a "Took N of 4" branch;
   - net weight (4.0 kg).
9. **Features joined**: B's order is butter 24 less the 5 being cleared, so 19 (RM 307.50).
10. **Weekly cap**: RM 1,500 for Stockvia's orders; the shift report shows "this week RM 307.50 of RM 1,500".

Nits fixed:
- a counting rule note on screen 47 ("Read wrong" vs a better price or No);
- D is 4 of 5 on both screens;
- A shows its unit prices (RM 687.00);
- the November line is removed ("since 1 Dec");
- buttons 46/54 px on the canvas, chips 12 px, the toggle labelled "On";
- "See each batch ›" on screen 51;
- the held card leads on (›);
- the auto order is sent at 9:14 am (inside the Supplier-message hours);
- research gained a section on date marking (Food Regulations 1985, reg. 14): nothing past its date is sold, set or donated.

Not done:
- the customer-side expiry display (session A's app);
- GLOSSARY "Autonomy Ladder": updated when ticket 19 is built.

## Round 2: not passed, 74/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-trust-waste-design-r2/`.

| Criterion | Score |
|---|---|
| Working product | 30/40 |
| Real-world usefulness | 22/30 |
| Creativity | 15/20 |
| Demo | 7/10 |

Round-1 fixes verified, with the exceptions below.

Important:
1. An auto order could come before the price comparison: the first allowed reply wins.
2. "24 less the 5 cleared" double-counts: the plan already holds the 5, and 12 in stock cover 17 days.
3. The weekly cap was not clear about whether it is per Supplier or all.
4. Any mismatch at delivery counted as "read wrong", including short deliveries.
5. "Make a clearance key" implied that Stockvia writes to the POS.
6. No one pulls stock on the expiry day.
7. The Less waste card did not add up from screens 48–50 (thrown away, and the dates).
8. ADR-0012 ("the Yes before any order") and GLOSSARY contradicted the design.

Nits:
- "(screen 48)" in UI copy;
- A's waiting reason;
- Read wrong/Cancel message on Telegram;
- the count after promotion;
- saved vs diverted full-price sales;
- the set's usual price;
- net weight;
- donation no-reply;
- the − / + stepper;
- 12 px rule text;
- 46 px buttons;
- amber for an informational card.

Open questions for the user:
- which food bank, and its rules;
- dry goods past best-before;
- a label printer;
- the weekly cap scope and amount;
- whether a short delivery should affect the ladder.

## Fixes after round 2 (v3)

The v2 board is archived in `pic/archive-trust-waste-v1/`.

1. **Only the round's best offer**: an auto order only after every Supplier asked has replied or the deadline passed, and only if that Supplier is the round's recommendation. Screen 46 shows "Best of 3 replies".
2. **Butter is not on the order**: "the 12 in stock cover sales to Thu 17 Dec". B's order is dark chocolate × 8 and milk chocolate × 6 (RM 239.20).
3. **One weekly total for all Suppliers** (RM 1,500, Manage → Limits). Screen 47 shows "Its orders this week RM 239 of 1,500, all Suppliers together".
4. **The delivery is compared with what the Supplier wrote**: the Owner says "Stockvia read it wrong" (reset) or "changed / delivered short" (keeps its count).
5. **Clearance**: "Clear these 5 ›", then "add the key CLR-BUTTER at RM 8.90 in your POS, stick 5 labels, tap Done", the same flow as screen 8.
6. **On the date**: the shop page and sets drop the item by themselves; the Staff get "Pull 3 × butter 250 g, remove the CLR key".
7. **Screen 51 is dated Mon 21 Dec, "1–20 Dec"**, and every line adds up from screens 48–50:
   - butter 5 cleared, 1.25 kg, RM 38.00;
   - cream 4 donated, 4.0 kg, RM 48.00;
   - thrown away 2 flour + 3 butter, 2.75 kg, RM 29.20;
   - saved 5.25 kg, RM 86.00.
8. **New ADR-0014** "A Supplier the Owner allows may be ordered from without the Yes …" (amends ADR-0010 and ADR-0012; proposed until the user approves the design). GLOSSARY "Autonomy Ladder" updated. ADR-0013 was already taken by another session's forecast ADR, so this one is 0014.

Nits fixed:
- the "(screen 48)" line is gone;
- A waits because it is "not allowed yet";
- messages are sent by Stockvia on Telegram when the Owner taps Send;
- a matching delivery counts as one more reading;
- "(some buyers might have paid full price)";
- the set shows "Usually RM 37.80 (16% off)";
- "4.0 kg net";
- no reply by Tue noon → the set is offered instead;
- − / + stepper;
- rule text on screen 45 is 14 px;
- `.btn.small` 48 px;
- "It stops by itself" is gold (informational).

## Round 3: not passed, 78/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-trust-waste-design-r3/`.

| Criterion | Score |
|---|---|
| Working product | 31/40 |
| Real-world usefulness | 23/30 |
| Creativity | 16/20 |
| Demo | 8/10 |

Round-2 fixes verified; every number on 46–51 recomputed and correct. One regression: the clearance-set 5% rule from round 1 was gone.

Important:
1. The cream set (16% off) broke screen 8's set rule (limit 5%, POS key first) and did not show the partner item's stock (regression).
2. Whether goods may be sold on their date disagreed: research §1b, `stock/lib/lots.ts` (`expiryDate >= day`, sold on the day) and screen 48 (dropped on the day).
3. The cream card broke its own rule (no forecast line, no clearance price at 3 days), yet 51 counted all 4 donated as saved.
4. A's RM 687 order looked like an ordinary Yes order; the code holds it as `order_limit` ("Yes, order anyway").
5. Screen 24 (same Supplier B) still said "Nothing is ordered until you tap Yes".
6. The reply deadline that closes a round was nowhere defined.
7. No Staff screen; "Pull 3 × butter" broke the Staff no-quantities rule and pre-empted the forecast.

Nits:
- stepper 40 px; toggle row; back links 20 px; primary 54 px; two gold buttons on 48; 12 px rule text;
- "every 5th order asks" invisible; no screen for read-wrong vs changed;
- a Supplier whose channel is manual WhatsApp could be allowed;
- the week undefined; stop-switch queue;
- GLOSSARY and ADR cross-references;
- cream kg approximate; food bank no-show;
- "Expected left 5 → thrown 3"; who removes the CLR key;
- no time-saved number on 47.

## Fixes after round 3 (v4)

The v3 board is archived in `pic/archive-trust-waste-v1/`.

1. **Cream set**: "Usually RM 37.80: 16% off (clearance sets may pass your 5% limit, never below cost) · cost RM 29.30, you keep RM 2.60 · chocolate: 9 in stock · key CLR-SET-CREAM"; the button is "Make the set ›" (the key is made first).
2. **The date is the last day of sale**, as `lots.ts` already does: "Goods sell through their date; the day after, Staff pull them." Screen 52 has "Fri 18 Dec, the day after the date".
3. **Cream forecast line**: "At usual sales (1 a week) none go before then, so a clearance price alone would not clear them", so all 4 would be left and 51's saved 4 is consistent.
4. **A is a held amber card**: "Over your RM 600 limit for one order. Held for you." with "Yes, order anyway / No".
5. **Screen 24** (negotiation board) now says "… unless you allowed this Supplier to order by itself (Manage → Suppliers): then "best of the round → ordered by Stockvia"." Screen 44 carries the channel (Telegram ✓) on each Supplier.
6. **The round closes** when every Supplier asked has replied, or 12 shop hours after asking (as for reminders); screen 46 shows "Round closed 9:00 am, best of 3 replies".
7. **New screen 52, Staff tasks**, no amounts or RM: stick clearance labels on butter dated 17 Dec; food bank pickup Tue 6 pm; on Fri 18 Dec pull every butter dated 17 Dec and record it thrown away; the Owner removes the CLR-BUTTER key.

Nits fixed:
- 48 px − / + stepper; one gold button per card;
- B shows "next Yes check: order 3 of 5";
- only Telegram Suppliers can be allowed (44, toggle text);
- week = Mon–Sun, both caps on screen 45;
- the stop switch: on restart, each waiting order is Send or Cancel;
- "about 4 kg (1 L ≈ 1 kg)"; not collected by 6 pm → back on the list;
- 50 shows "Expected left 5 → cleared 5, thrown 3";
- 47 shows "Your Yes taps saved this week 1".
- ADR-0014 updated with the round deadline, the week, Telegram-only and the over-cap hold.

## Round 4: not passed, 79/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-trust-waste-design-r4/`.

| Criterion | Score |
|---|---|
| Working product | 32/40 |
| Real-world usefulness | 23/30 |
| Creativity | 16/20 |
| Demo | 8/10 |

Every number and weekday recomputed and correct. Round-3 fixes hold, except that 44 shows the channel only on B and A.

Important:
1. The clearance competes with itself, and "saved" is too high. Only 5 of the 12 packs dated 17 Dec carry a clearance price, 10 days early, next to 7 at full price. Screen 50's own numbers show full-price sales falling from 7 to 4. Against the forecast, only 2 fewer were thrown (3 vs 5), yet the card says 5 saved.
2. The delivery check has no screen. It is the one check left after the Owner allows a Supplier: the Owner chooses "read wrong" or "changed or sent less".
3. The demo has no path it can film truthfully. A Supplier allowed after 7 right, an auto order and a 1–20 Dec waste card cannot be real before 8 Dec, and nothing marks them as examples.

Nits:
- back links 20 px; the toggle row 24 px;
- clearance price RM 8.90 equals B's current price, while the batch cost is 7.60;
- the set price rounds to RM 31.80 in `setPrice`;
- `web-sets` refuses a discount above the cap, and no ADR records the exception;
- no basket evidence for the set's partner; flour missed with no reason and no "Not now";
- who prints the labels;
- the Staff tab bar differs from screens 5 and 6; 12 px body text;
- 47 vs 17 wording; ADR-0014 "Telegram only" vs the WhatsApp Business adapter;
- the stop switch's `releasePaused` sends queued messages by itself, so ADR-0014 must list that code change;
- GLOSSARY lacks Clearance, Donation and Less waste;
- B's count after Stop; C used as the example of one held line;
- "Handed over" vs "Donated ✓".

## Fixes after round 4 (v5)

The v4 board is archived in `pic/archive-trust-waste-v1/` (`trust-waste-v4.html`, `-v4.png`).

1. **Clearance no longer competes with itself**:
   - It starts 4 days before the date, on every pack of that date at one price, in a clearance basket. Butter: 6 left, 4 days to Fri 11 Dec, 1 would sell and 5 be left; "Clear all 6 ›" at RM 8.40, with Not now.
   - Screen 50 counts "Fewer thrown than expected" (5 expected left → 1 thrown: 4 · 1.0 kg · RM 30.40). It also says "Clearance sold 5: 1 would have sold at full price". Price given up is RM 10.50.
   - Screen 51 recomputed: 5.0 kg / RM 78.40 fewer thrown than expected (butter 1.0 kg RM 30.40 + cream donated 4.0 kg RM 48.00); thrown away 2.25 kg / RM 14.00.
   - The ESG export keeps "sold on clearance" and "fewer thrown than expected" in separate columns.
2. **New screen 53, the delivery check** (Owner only): B's words beside the delivery note, "Stockvia read it wrong · B back to 0" or "B changed it or sent less · keeps count", with a message ready to send; a matching line counts one more reading.
3. **Example data is marked**: 44, 46, 47, 50, 51 and 53 carry an "Example" tag and "(example weeks)" in the label. Nothing on them is shown as real use.

Nits fixed:
- 44: every Supplier shows its channel (C: "WhatsApp (you send): cannot be allowed"); "Stop keeps the count";
- clearance price RM 8.40 (not B's current 8.90), batch bought 13 Nov;
- set price RM 31.80, keep RM 2.50, "together 14× in 8 wks";
- flour: "Offered 2 Dec; you tapped Not now";
- labels: the Owner prints them, Staff move every pack of the date to the basket;
- Staff tab bar Today / Receive / Online / Stock;
- 47 says "Held for you" and adds "Your time this week";
- "Handed over" records the donation;
- ADR-0014: the channel rule (Telegram now, WhatsApp Business once connected), and the stop switch's `releasePaused` change and screen 53 in Consequences.

Not fixed (nits):
- back links 20 px and the toggle row 24 px (board-wide, all boards);
- 12 px body text;
- `web-sets` needs a clearance exception to the set cap: decided when ticket 20 is built;
- GLOSSARY terms Clearance, Donation, Less waste;
- ADR-0010 and ADR-0012 back-references;
- 46 still uses C as the held example.

## Round 5: not passed, 80/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-trust-waste-design-r5/`.

| Criterion | Score |
|---|---|
| Working product | 32/40 |
| Real-world usefulness | 23/30 |
| Creativity | 17/20 |
| Demo | 8/10 |

Round-4 fixes verified, including every number, weekday and the set price (`setPrice` 31.752 → 31.80).

Important:
1. The delivery check compared the Supplier's words with the delivery. It should compare what Stockvia read and ordered: as drawn, a misreading delivered at the Supplier's real price would count as "read right".
2. Rates contradicted each other: butter sold 18 since 13 Nov, then only 1 in 4 days; cream sold 1 a week but "together 14× in 8 wks".
3. Tickets 19 and 20 still carried the 6 Dec acceptance criteria.
4. B's words were timed after the round had closed (46 vs 53).

Nits:
- 12-hour round close vs the reminder clock;
- 12 px body text, back links 20 px, toggle row 24 px;
- "Example" vs "Sample data";
- wrapping on 50;
- 51's mixed line;
- two donation records;
- "order 3 of 5";
- ≤ vs <;
- 47's time without a baseline;
- the set evidence period;
- A's order is always over RM 600;
- the customer side shows no clearance dates.

This is round 5 with a total above 75, so the loop stops here. The fixes below were made after round 5 and were not reviewed again.

## Fixes after round 5 (v6, not reviewed again)

The v5 board is archived in `pic/archive-trust-waste-v1/` (`trust-waste-v5.html`, `-v5.png`).

1. **Three-way delivery check** (screen 53, 45, 47, ADR-0014, GLOSSARY):
   - The screen shows B's words (Sun 4:10 pm, "17.80"), the order (RM 17.30, Stockvia's reading) and the note (8 × RM 17.80).
   - D = W ≠ R pre-selects "Stockvia read it wrong · B back to 0"; R = W ≠ D would pre-select "B changed it". A delivery matching the order counts.
   - Ticket 19 gets the three cases as tests.
2. **One rate for butter**: 12 came in on 13 Nov, 6 sold at full price at 2 a week, so 1 more goes in 4 days and 5 would be left. The outcome (5 cleared, 1 thrown, 4 fewer) is unchanged. On cream, the set evidence is "together 6× in 8 wks". On 46, "Butter is not on it: none needed before the next order".
3. **Tickets 19 and 20**: the acceptance criteria from ADR-0014 and this design are added, to hold once the user approves the design.
4. **Timeline**: B wrote on Sun 4:10 pm, before the round closed Mon 9:00 am.

Nits fixed:
- 50's amount does not wrap;
- 51: "Clearance: 4 fewer thrown";
- 44: "next Yes check in 2 orders";
- 45: "at most RM 1,500";
- 52: the Owner records how many, Staff mark it collected.

## Approval

2026-12-07: the user approved design v6 (`pic/stockvia-shop-9-trust-and-waste.png`, screens 44–53). Tickets #19 and #20 are built after the Loyverse connector, test-first. The real shop still has to confirm the numbers: the RM 1,500 weekly cap and clearance starting 4 days ahead.
