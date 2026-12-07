# Review: POS connection design (Owner screens 36–41), 2026-12-07

Deliverable: `result/prototypes/customer-shop/pos-connect.html`, rendered as `pic/stockvia-shop-8-pos-connect.png`.
Compared with: `result/research/2026-12-06-pos-connectors.md`, `result/research/2026-12-06-pos-and-marketplaces.md`, `result/DESIGN.md`, `result/track-card.md`, ADR-0012, screens 28–35.

## Round 1: not passed, 66/100 (model estimate)

Fresh read-only review subagent; it rendered the HTML itself with Python Playwright and measured buttons. Screenshots: `pic/reviews/2026-12-07-pos-connect-design-r1/`.

| Criterion | Score | Main reason |
|---|---|---|
| Working product (40) | 27 | Loyverse path matches the research; some claims go beyond it (6 months, "free plan works", "columns are known"), and failure states are missing |
| Real-world usefulness (30) | 20 | Plain copy; but StoreHub (non-Pro) and Qashier stay on a weekly export, and the key has to be copied from a computer to a phone |
| Creativity (20) | 12 | Preview before import, 2 failures before Needs you; no moment where the connection visibly works |
| Demo (10) | 6.5 | Hourly sync: a 2-minute video cannot show "rang up a sale, it is in Stockvia" |

Important (by impact):
1. Screens 38 and 36: "Loyverse gave 6 months" and "Free plan works" are not in the research. Unlimited sales history is a paid add-on (USD 5/store/month) [S]; free-plan API history is [U].
2. Screens 36 and 40: "the columns are known" and "StoreHub layout · Known" are [U] (headers not published). The StoreHub path is "Offline Transactions", not "Transactions"; "up to 12 months" has no source; "Is Cancelled" is "Is_Cancelled". No state for an export without product lines.
3. Screens 37, 39 and 41: the Loyverse token gives full access, so "never changes anything" is only Stockvia's promise. "Delete in Loyverse **or** remove here" leaves a live full-access key.
4. Screens 37 and 41: copying a long key from a computer to a phone.
5. Screens 38→39: not the same as the file import (31–32). Missing "Skipped" and "Already imported" (file and Loyverse receipt numbers differ, so overlapping days can count twice), no 24-hour Undo, a weaker sample-data removal, and no "Next: step 2".
6. Screens 40 and 36: export-only POS still weekly (the research says daily at end of day); "(screen 23)" should be screen 16; the StoreHub Pro "syncs by itself" claim rests on an unofficial client.
7. Screens 37 and 41: only one failure state. Missing: wrong key at entry, Loyverse not answering (quiet retry), several stores on one account, a plan downgrade. Not said: stock after the last sync is estimated.
8. Screen 41 vs 28: the EasyParcel row and HitPay's "Until then" line were dropped.
9. Demo and creativity: no "it works" moment. Fix: ring up a sale at the counter, and the webhook (treated only as a hint, then re-fetched with the key) shows it within seconds; hourly check as a backstop.

Nits:
- uppercase `.how` breaks DESIGN §3;
- no Next button on 36;
- gold chips look tappable;
- "Sh" vs "SH" marks;
- AutoCount and SQL POS are separate vendors;
- informational amber card on 38;
- small buttons under 48 px;
- "API", "till", mixed "key/token" words;
- no 4-step bar;
- screen 29 step 1 text not updated;
- the note on 41 is in UI type;
- 14 receipts/hour against about 26/day;
- ADR-0012 and GLOSSARY lack the POS port;
- EasyStore/Shopify sign-in not drawn (and whether EasyStore POS sales arrive as orders is [U]).

What was fixed: see round 2.

## Fixes after round 1 (v2: screens 36–43)

The v1 PNG and HTML are archived in `pic/archive-pos-connect-v1/`, together with the screen-29 image as it was before.

1. **Loyverse history**:
   - "Free plan works" is now "Older history may need Loyverse's paid add-on".
   - Screen 38 no longer says "Loyverse gave 6 months". It shows the dates actually pulled, with a gold (not amber) card saying "Loyverse gave 31 days" and two ways to add older sales.
2. **StoreHub**:
   - The "Known" and "no column questions" claims are removed; the first file asks one question (screen 30).
   - The path is now "Offline Transactions".
   - "Up to 12 months" is now "the widest dates it allows".
   - A zip is accepted as it is.
3. **Key wording**:
   - Screen 37 now says "This key opens your whole Loyverse account", and that Stockvia reads only receipts, refunds and products and keeps no customer names or phones.
   - Screen 40 shows "ends a91f · added 7 Dec", with Disconnect **then** delete in Loyverse.
4. **Computer and phone**: screen 37 gives a one-time short link (stockvia.my/c/7Q4K, 30 minutes) to open the same page on the shop computer, and a Paste button.
5. **Same import flow as 31–32**:
   - The preview adds "Already imported" and "Skipped", and states the overlap rule (days a file brought in are taken from Loyverse instead).
   - The sample-data removal card is the same as screen 31.
   - Screen 39 adds "Imported ✓", Undo for 24 hours, and "Next: step 2".
6. **Export-only POS**:
   - The upload is now daily at closing via the upload link (screen 16, not 23), with a 9 pm reminder.
   - StoreHub Pro now reads "tested on your shop first".
7. **Failure states** (new screen 43): key refused at entry, quiet "Trying again" (it says stock is estimated meanwhile), "Key stopped working" after 2 refusals (also in Needs you), and two stores on one account.
8. **Connections list**: screen 42 has every row of screen 28 (HitPay's "Until then" line and EasyParcel included), with the POS row on top.
9. **The "it works" moment**: screen 39 asks the Owner to ring up one sale at the counter, and shows it arrive about 7 s later with its effect on stock. Sales arrive "within minutes"; an hourly check catches anything missed.

Nits fixed:
- no uppercase text;
- a Next button;
- no gold chips;
- distinct brand marks;
- AutoCount and SQL POS split;
- buttons at least 40 px in the design (48 on a device);
- "counter" instead of "till";
- the word "API" removed;
- one word, "key", throughout;
- 4-step bar;
- screen 29 step 1 now reads "Connect it (Loyverse, EasyStore, Shopify) or upload its export";
- the note on screen 42 is a dashed `.note`;
- 52 receipts since connecting.

Not done in the design:
- the EasyStore and Shopify sign-in screens (the "try one sale" step on screen 39 is the check that POS sales really arrive);
- the plan-downgrade state;
- ADR-0012 and the GLOSSARY entries: written when the port is built.

## Round 2: not passed, 73/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-pos-connect-design-r2/`.

| Criterion | Score |
|---|---|
| Working product | 29/40 |
| Real-world usefulness | 21/30 |
| Creativity | 15/20 |
| Demo | 7/10 |

Measured on a 360 px canvas phone (a device is about ×1.04):
- secondary buttons 44 px;
- primary 50 px;
- the check row 29 px;
- chips 11 px.

The round-1 claim "40 px in the design = 48 on a device" was wrong: it used DESIGN's 312 px width, not this 360 px canvas.

Important:
1. Screen 39 "9 left" contradicts itself: there is no count before step 2, and the key does not read stock.
2. The test sale had only an "Arrived" state, no "waiting" or "nothing came".
3. The test sale leaves a real receipt (cash drawer, reports).
4. The recommended computer path had no computer-side screen; the 4-character code could be guessed.
5. Formats and frequency conflicted across screens 16, 29, 36 and the spec: Excel or CSV, weekly or daily, and "Sales by item" is a totals report.
6. StoreHub and Qashier had no reliable path. There was no "one row per sale" state, and no Qashier screen. The real shop's POS is still unknown.

Nits:
- "pull again" after Unlimited history is [U];
- SQL POS "Excel" is [U];
- the "7 seconds" is not measured;
- the timeline was inconsistent (test at 10:02 before the 10:05 import; 52 receipts);
- screen 29's gold "Start ›" chip;
- EasyStore's "Growth plan" was unclear;
- who gets the 9 pm reminder.

## Fixes after round 2 (v3: screens 36–43b)

1. **Screen 39**: no stock number. The test result reads "Not counted as a sale. Stock shows after step 2 (today's count)". Screen 40 says stock comes "from your count of 7 Dec, less sales".
2. **New screen 43b**: "Nothing yet from the counter" after 10 minutes (counter online? right store? offline sales arrive on reconnect) with Check now. The "key refused" and "two stores" states moved here.
3. **The test**: "Wait for the next customer, or ring up one item and cancel it at once". It shows Arrived ✓ 10:07:21, then Cancelled ✓, "not counted as a sale".
4. **New screen 37b**, the shop computer's key-only page:
   - styled like screen 16;
   - the code is longer (7Q4K-M2XP-H9);
   - it works once, for 30 minutes, and locks after 5 wrong tries;
   - the phone moves on by itself.
5. **One rule everywhere: CSV or Excel, every day at closing.**
   - Screen 16 now reads "CSV or Excel, up to 4 MB · every day at closing".
   - Screen 29's generic path is "the report with one row per item on each receipt (not the Sales by item totals)", and "Excel or zip? Pick it as it is".
   - Spec table row (Owner time) updated: connected POS 0 minutes; others about 1 minute daily, with a 9 pm alert.
   - *Code note*: the sales upload refuses Excel today (`app/owner/setup/connect/actions.ts`). Reading .xlsx (zip + XML, Node zlib, no new dependency) is part of building the POS port.
6. **New screen 41b (Qashier)**: Transactions → EXPORT → Transaction Details, English or Malay headers, "(Voided)" left out. Screens 41 and 41b have the "one row per sale" state. The real shop's POS brand goes to the user as a question.

Nits fixed:
- Unlimited history now reads "may let Stockvia pull older sales; Stockvia shows what came";
- SQL POS now reads "CSV or Excel";
- times are labelled as an example, to be measured on the shop's counter;
- the test is at 10:07, after the 10:05 import;
- screen 40 is dated Wed 9 Dec, with "Since then (2 days) 52 receipts";
- the key wording admits the one write (a sale notification);
- buttons are 46 px secondary and 54 px primary on the canvas, the check row 46 px, chips and state labels 12 px;
- screen 29 has a row with "›" instead of a gold chip;
- "POS needs EasyStore's Growth plan";
- the 9 pm alert goes to the Owner and the Staff on shift.

Re-rendered: `pic/stockvia-shop-8-pos-connect.png`, `stockvia-shop-6-connect-data.png`, `stockvia-shop-4-purchasing.png`. The previous screen-16 image is archived in `pic/archive-pos-connect-v1/`.

## Round 3: not passed, 78/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-pos-connect-design-r3/`.

| Criterion | Score |
|---|---|
| Working product | 32/40 |
| Real-world usefulness | 22/30 |
| Creativity | 16/20 |
| Demo | 8/10 |

Every round-2 fix was verified as holding. Buttons are now 54 / 48 / 46–48 px on the canvas.

Important:
1. The daily upload path (probably the real one) had no owner. The spec charged it to the Owner, which breaks the 15-minute cap, and Staff got no steps, no error states and no reminder design.
2. The Loyverse connection ignored Loyverse's own stock counts; the spec says a POS that keeps counts is imported.
3. "Undo this import" was undefined while connected.

Nits:
- design screen numbers in UI copy;
- the "5 wrong tries lock the link" logic;
- Qashier partial refund and Unpaid;
- a fixed 9 pm reminder;
- the weekly product list;
- Disconnect does not say the sale notification is removed;
- "Nothing is lost" was absolute;
- two states drawn at once on 37 and 37b;
- "returns" collides with GLOSSARY's Return (to a Supplier);
- the sample-data card shorter than screen 34;
- 11 px brand marks;
- no EasyStore/Shopify sign-in screen;
- Loyverse OAuth not considered.

Open questions for the user:
- POS and plan;
- a real export;
- a counter computer or not;
- closing time and rest days, and who uploads;
- stock tracking in the POS;
- the number of stores.

The user answered the first on 2026-12-07: "don't know yet". So Loyverse is built first, plus the daily upload.

## Fixes after round 3 (v4: screens 36–43b, 13 screens)

1. **The daily upload is the Staff's job at closing**:
   - New screen 41c, the counter computer's upload page: that POS's export steps; "Received ✓"; error states that save nothing ("one row per sale", "already in"); the Staff phone alert 1 hour after closing time.
   - The spec row now reads Staff about 1 min a day, **Owner 0**.
   - Screens 41 and 41b say the Staff do it.
2. **Step 2 on screen 39**: "Today's count: Loyverse has it". It uses Loyverse's stock as today's count, and the Owner checks 5 items; without stock in Loyverse, it counts by sheet. Screen 40's stock line: "Loyverse's, checked every Sunday". The test sale's cancel puts butter stock back to 31.
3. **Undo while connected**: "Undo also disconnects Loyverse (key forgotten, sale notification removed), so you can connect again, e.g. to another store."

Nits fixed:
- no screen numbers in UI copy (only in notes);
- 37b reads "the code is long and works once; repeated tries from one computer are blocked";
- Qashier partial refunds and Unpaid handled;
- the reminder comes 1 hour after closing time;
- the weekly product list is on 41b;
- Disconnect says Stockvia removes its sale notification and forgets the key;
- screen 43: "within 31 days … until then stock is estimated";
- screen 37 shows an empty key box; 37b marks "After Send";
- "refunds put back into stock" everywhere on these screens;
- the sample-data card matches screen 34;
- brand marks are 12 px;
- new screen 36b: EasyStore/Shopify sign-in, allow, then the one-sale check.

Not done: Loyverse OAuth ("Sign in with Loyverse") is left for later: it needs Loyverse to register Stockvia as an app, and nothing about that is researched yet.

## Round 4: not passed, 78.5/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-pos-connect-design-r4/`.

| Criterion | Score |
|---|---|
| Working product | 32/40 |
| Real-world usefulness | 22/30 |
| Creativity | 16/20 |
| Demo | 8.5/10 |

Important:
1. Screen 39 showed a stock number before the count (a round-2 problem returned).
2. Which stock counts with Loyverse was undefined: a Sunday overwrite would wipe deliveries not entered in Loyverse.
3. "Send us that one file" broke grilling-log Q53 (the shop's data is not handed to the team).
4. Screen 41c hard-coded StoreHub's report in its error text.
5. The upload link was never put on the counter computer.

Nits:
- Loyverse OAuth *is* in the research (round 3's note was wrong);
- the consent text left out stock;
- Undo did not cover live sales or deleting the key;
- 41c: rest days, "today" only, what "already in" means;
- screen 16 vs 41c, and spec line 290;
- no escalation for "Trying again";
- amber used for informational cards;
- "returns";
- screen numbers in screen 29's copy;
- the step-2 title;
- 企划书/proposal still said the Owner uploads a CSV.

## Fixes after round 4 (v5)

1. **Screen 39**: the cancelled test sale now reads only "Not counted as a sale."
2. **Step 2 asks one question**: are deliveries also entered in Loyverse?
   - Yes: Loyverse's stock is kept.
   - No: it is used once as today's count; the Owner checks 5 items Stockvia picks (the biggest sellers), and each Sunday the differences are listed for the Owner to accept. Nothing is overwritten.
   - Screen 40: "Stock: count 7 Dec + deliveries − sales" and "Sunday: 2 differences with Loyverse to look at".
3. **"Your file stays with you"**: on 41 and 41b the preview says so, saves nothing, and Stockvia lists the likely other reports to try until the preview shows products.
4. **Screen 41c**: the steps come from the report the Owner set up. The dates run "from Sat 5 Dec (last upload) to today". "No product lines: export Offline Transactions, as set up. Still the same? The Owner is told in Needs you". "Already in: only receipts not yet in are added".
5. **Screen 41**: "Then: the counter computer, once": open `stockvia.my/u/K7P2-9QXM-4D`, bookmark it; remove it in Connections.

Nits fixed:
- **Screen 37 is now "Sign in with Loyverse" first** (read receipts, items and stock; the research has OAuth with these scopes, [S3]), and the access key second, with the full read list.
- Screen 38's title is "Loyverse connected ✓".
- Undo removes sales that came in since, and reminds the Owner to delete a key in Loyverse.
- No reminders on closed days.
- Screen 16 accepts "CSV, Excel or zip" and shows the POS's steps.
- Spec line 290 matches.
- "Trying again" goes to Needs you after 3 hours.
- Informational cards on 36b, 41 and 41b are gold.
- "refunds put stock back".
- Screen 29's copy has no screen numbers.
- The step-2 title is "Items you reorder, today's count".
- The 企划书 and proposal.md rows (after closing; POS without API) now say the Staff upload at closing and the Owner's time is 0.

Not done (nit): the scheduled e-mailed POS report (a spec stretch) is not in this design.

## Round 5: not passed, 78.5/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-pos-connect-design-r5/`.

| Criterion | Score |
|---|---|
| Working product | 31.5/40 |
| Real-world usefulness | 22.5/30 |
| Creativity | 16.5/20 |
| Demo | 8/10 |

Round-4 fixes verified, except screen 16 still saying "returns". No overflow on any of the 13 screens; the smallest text is 12 px.

Important:
1. Sign in is recommended on 37, but 40 and 43 only draw the key path ("Replace the key", "Paste a new key"); there is no "Loyverse access removed → Sign in again".
2. 37's sign-in text says "nothing more than that", yet 39 and the key path add a sale notification; whether OAuth can register the `receipts.update` webhook is [U].
3. The Loyverse step 2 (the deliveries question, 5 items to check, the Sunday differences) is only text; the only drawn step 2 is screen 33 (count all 24).
4. Spec lines 43, 45, 58, 109 and 298 still say weekly CSV, a POS snapshot overwrites, and Staff use only the online-orders page; Q54 says POS connectors come after submission.
5. The closing alert comes 1 h after closing, when the Staff have left; whether the phone can upload is not said.

Nits:
- 40's "Sunday: 2 differences" on Wed 9 Dec, two days after connecting;
- small primary buttons on 37, 43, 43b;
- 12 px body text, especially 41c's Staff steps;
- 41b "Partially Refunded" line-level refunds [U];
- who exports the product list;
- 39 has no Waiting state and no step bar;
- 42 shows no link removal;
- 36's group title reads as if the Owner uploads;
- 36b: EasyStore customer names not kept;
- ADR-0012 and GLOSSARY do not name the POS port.

Question for the user raised by the reviewer: is the Loyverse connector built before the 8 Dec deadline or after submission (Q54)?

This is round 5 with a total above 75, so the loop may stop here. The fixes below were made after round 5 and were not reviewed again.

## Fixes after round 5 (v6, not reviewed again)

The v5 screens are kept as the round-5 screenshots in `pic/reviews/2026-12-07-pos-connect-design-r5/`; the board PNG was re-rendered in place.

1. **Sign in is the main path through to the end**:
   - Screen 40 shows "Signed in to Loyverse · since 7 Dec" (a key shop sees "Access key · ends a91f" and Replace the key). Disconnect says to remove Stockvia in Loyverse (Back Office → Apps) or delete a key.
   - Screen 43 shows "Access removed → Sign in again"; key shops see "Key stopped working → Paste a new key".
2. **Screen 37's sign-in text** now reads "read receipts, items and stock, and one sale notification", matching 39 and the key path. Whether Loyverse's OAuth may register the `receipts.update` webhook is still [U]. Check it with a free Loyverse developer account before building. If it may not, sign-in shops fall back to the 10-minute check, and screen 39's test sale shows up within 10 minutes.
3. **New screen 39b**, step 2 for a Loyverse shop:
   - the deliveries question (Yes / No, only sales);
   - 5 biggest sellers to check, each with Loyverse's count and Right / Change;
   - "Save today's count"; the other 19 take Loyverse's count.
4. **New screen 39c**, "2 stock differences" on Sun 13 Dec:
   - Stockvia vs Loyverse per item, with a likely reason;
   - "Use 11 / Keep 14", or count the shelf;
   - nothing changes until the Owner chooses, and Loyverse is never written to.
   - Screen 40 now shows "Sun 13 Dec: first stock comparison", which removes the date contradiction.
5. **Spec** changes:
   - Goal 2 no longer says "weekly CSV".
   - The line "sales once or twice a week" now says "may be up to a day old".
   - Goal 7 and the scope list use the keep-or-compare rule, not a snapshot overwrite.
   - The Staff role includes the closing upload, in the scope and the hardware line.
   - The time-table row notes Q54 and the user's 2026-12-07 request to build Loyverse first. Until the connector runs, those shops upload like the others.
6. **Screen 41c**: the alert comes at closing time, on that page and the phone of the Staff on shift. "The link works on the phone too … Missed tonight? Tomorrow's file covers both days."

Nits fixed:
- 36's group title is "Staff upload the day's export at closing";
- primary buttons on 37, 43 and 43b are full size;
- 41b: "if the file does not say which, the preview asks"; "the Staff upload the product list too";
- screen 16 reads "2 refunds put back into stock" (no "returns").

Not fixed (nits):
- 12 px body text on 41c;
- 39 has no Waiting state or step bar;
- 42 does not show removing the link;
- 36b says nothing about EasyStore customer names;
- ADR-0012 and GLOSSARY do not name the POS port.

## Approval

2026-12-07: the user approved design v6 (`pic/stockvia-shop-8-pos-connect.png`). Next: build the `PosFeed` port, Loyverse first, with the daily upload as the fallback for other POS. The nits listed under "Not fixed" stay open. Before building webhooks, check with a free Loyverse developer account whether OAuth may register the `receipts.update` webhook.
