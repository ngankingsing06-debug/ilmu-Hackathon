# Review loop: the Stockvia build (tickets 01–18)

Champion standard (CLAUDE.md), code review. Fresh read-only review subagent per round. Screenshots: `pic/reviews/2026-12-06-stockvia-build-r<N>/`.

## Round 1 (2026-12-06): 52/100, not passed

| Criterion | Max | Score | Pass line |
|---|---|---|---|
| Working product | 40 | 25 | 32 ✗ |
| Real-world usefulness | 30 | 8 | 24 ✗ |
| Creativity | 20 | 16 ✓ | 16 |
| Demo | 10 | 3 | 8 ✗ |
| **Total** | 100 | **52** | |

Tested first-hand: `npm run check` green (1303 pass after re-running two load timeouts), production build passes, `npm run simulate` exits 0 (still the bakery day). App run in shop mode on scratch PGlite with the sample shop loaded, outside services stubbed, walked at 390 px and 1280 px as Owner, Staff, three customers, and a Supplier via Telegram webhook posts. Seen working: sign-in and locks, Staff enrolment, setup wizard (sheets, six chat exports, POS file with date question, refund, Undo, sample → real switch), Telegram binding and replay protection, the negotiation loop with automatic counter and a single order from two simultaneous Yes taps, the customer shop with caps and token protection, the Staff Online tab with only the amount to collect, online payment with forged/wrong/replayed webhooks refused, rider booking, route protection.

### Gaps (by impact)
1. **[important]** No live URL and no Real User; M2-shop deploy items unbuilt (`regions: ["sin1"]` missing in `vercel.json`).
2. **[important, seen]** Over-delivery is booked in and paid: 99,999 arrived against 360 → "Pay RM 1193714.10"; `fulfilment/lib/fulfilment.ts:381` caps only at 100,000; Staff path `receiving.ts:83` has no ordered cap; `afterReceipts → pay` would submit it automatically.
3. **[important, seen]** Stock projection counts days after a count twice (`day/lib/planning.ts:209,239`, `projectFrom = salesTo + 1`): counted items show Sold out, kits not offered, the Buy list over-orders.
4. **[important, seen]** One-tap quotes ask 0 Suppliers until 23 limits are typed; no last price +10% default or "Confirm all"; Buy list shows "price unknown" although chat prices are stored.
5. **[important, seen]** Without ILMU, Telegram replies are not read at all; the chat-export parser reads that format.
6. **[important]** All work since 4 Dec uncommitted (~274 paths); no key/shop-data scan.
7. **[important, seen]** Demo/bakery cards and the old order tracker on the real Owner's screens.
8. **[important]** Unbuilt agent work: 12-hour chase, replay last week, partner-stock check, daily HitPay reconciliation, night run after Today's own upload.
9–17. [nits] Ready card after Yes; courier options without carrier names; RM without thousands separator, "1 Suppliers", payment wording, repeated sizes in names; share link path doubled; refused order clears the form; 24 alerts from importing the opening count; sample online orders survive the switch; hydration warning; setup sheets without preview, `simulate` without a retail day, 1 kit instead of 3.

### Security and real-world risks
High: automatic payout for any quantity signed for; never run on Postgres/Supabase (9 parity tests skipped). Medium: shop mode falls back to PGlite when `DATABASE_URL` is missing (`screens/shop.ts:162`); per-IP limits trust forwarded headers (unverified on Vercel); Supplier bank-account table vs Terms 16.2; no secret/shop-data scan. Low–Medium: sample shop orderable before the switch. Low: Lalamove sender phone not +60; webhook bodies read before the size check.

### Must fix before deploy
Over-delivery payment cap; projection from the latest count; default limits at last price +10% with Confirm all; hide demo-only cards in shop mode; Postgres/Supabase parity run, `regions: ["sin1"]`, `DATABASE_URL` guard; commit (with the user's go) and the key/shop-data scan.

Reviewer: read-only; skills `G/engineering/code-review`, `S/agent-environment-design`.

## Fixes after build review round 1 (2026-12-06)

Test-first: each fix has a test seen failing on the old code, then passing; each guard was mutation-checked by hand (the guard line reverted or weakened, the test must fail): 37 mutants, all killed (one survivor on the projection was closed by a further test first). Not committed (user's decision).

| # | Gap | Fix (code layer) | Test |
|---|---|---|---|
| 1 | Over-delivery paid (gap 2) | Migration `0036_over_delivery_held.sql`: on closing a Delivery that brings an order, what was accepted beyond the ordered quantity is held (`extra_quantity`, `extra_decision`): not in stock, not in the amount due; a trigger refuses more than 1.5 × the order when a line is confirmed (Owner and Staff alike, Staff never read prices); `decide_extra()` keeps it (stock up, paid at the agreed price) or sends it back (Return draft). `fulfilment`: `pay`/`afterReceipts`/`resume`/`bookIn` never pay while an extra is held; new `decideExtra`; journey shows `extraHeld` and items that were not on the order. Owner order page: "Keep at the agreed price / Send back" card. | `fulfilment.test.ts` "over-delivery never pays more than ordered" (6 tests: Owner path, send back, 1.5× on both screens, Staff + Billplz + automatic on, Owner + Billplz, item not on the order) |
| 2 | Projection counted twice (gap 3) | `day/lib/planning.ts`: per item, project from the later of the day after the last imported sale and the day after its latest count (`opening count` / `… stock count`), for both the shop page's availability and the Buy list. | `reorder-quality.test.ts`: setup day (sales to Fri, count Sun → nothing off, order 10 not 20), a later count of one item only, a count before the import changes nothing |
| 3 | Limits / Confirm all (gap 4) | `purchasing/assistant.suggestedLimits()`: last known price (chat backfill, deliveries, quotes; never held or sample) + 10%, to 10 sen; `limits()` returns `suggested`, `lastPrice`, `unpriced`; `confirmSuggestedLimits()` fills only empty limits. "Confirm all (N)" on Your limits, "Confirm suggested limits" on What to buy, items with no price listed. Buy list: `unpriced` + `pricedSoFar` ("RM 52,188.82 + 1 item without a price"). | `screens/tests/default-limits.test.ts` (sample shop: butter RM 11.60 → 12.80, sack RM 52.25 → 57.50; one tap, then the round asks Suppliers; an Owner's limit is never replaced; the jam tub is the one unpriced item) |
| 4 | No reading without ILMU (gap 5) | `setup/reply-reader.ts` (`chatQuoteReader`): the ticket-09 deterministic reader on one live reply, mapped through `supplier_items` (a pack of one is the unit). The shop's loop uses it when `ILMU_API_KEY` is unset (`reader: "code"`); the first reply it reads from a Supplier is held (`first_price`, `reader: "code"`); unreadable stays `unread` with the reason. | `screens/tests/code-reader.test.ts` ("butter 250g RM12.20/pc, whipping cream 1L RM21.00" → 12.20 / 21.00 held; next reply countered; "Ok boss…" held unread) |
| 5 | Demo parts in shop mode (gap 7) | By `appMode`: no "Use the sample shop's export", no PlayMorning card on Today; `/owner/orders` hides the old Sent / Supplier replied ? / What did they say? tracker in the shop (Returns stay). | `app/shop-owner-pages.test.ts` renders Today and Orders in shop mode on a shop store and fails on those strings |
| 6 | Deploy guards | `vercel.json` `regions: ["sin1"]`; `openShopDb` refuses to start on Vercel (`VERCEL`) without `DATABASE_URL`; the public shop shows products but refuses orders ("This is a sample shop…") while sample data is loaded (pickup, door and paid delivery). | `shop-mode.test.ts` (region), `shop-db.test.ts` (Vercel), `shop-online.test.ts` (sample shop refuses, the switch opens it) |
| 7 | Nits | RM with thousands separators (Owner and shop formatters); "1 Supplier" (agent note and the Ask result); courier options name the carrier; the share link is the site's origin + /shop (`shopPageLink`); a refused order keeps name, phone and address (controlled fields). | `ui/owner/format.test.ts`, `ui/owner/plural.test.ts`, `ui/shop/service-name.test.ts`, `screens/tests/shop-link.test.ts`; the form fields: no test (UI state only) |

Seen on screen (shop mode, production build, scratch PGlite with the sample shop, screenshots in the scratchpad only): Today and Orders show none of the demo strings; order 0001 (24 butter ordered, 30 arrived) showed the held-extra card and RM 278.40 due, after Keep: "Pay RM 348.00"; Your limits showed "Confirm all", after one tap no pending suggestion; What to buy showed "Confirm suggested limits" and "+ 1 item without a price", Ask Suppliers then asked 6 Suppliers.

### Not fixed, and why
- Nits not done: Ready card to "decided" after Yes (not reproduced at the store seam; needs the reviewer's steps), test-payment wording (no agreed wording), product names repeating their size (comes from the sample generator's names; changing them moves its ground-truth fixtures), 24 alerts from the opening count (the alert source could not be identified with confidence), sample online orders surviving the switch (new ones can no longer be placed: item 6; removing old ones needs `remove_sample_data()` rewritten), hydration warning, setup sheet preview, `simulate` retail day, 1 kit instead of 3.
- Gaps 1, 6, 8 (live URL and Real User, commit and key scan, unbuilt agent work) and the Postgres/Supabase parity run: need the user's go, a Supabase project, or are new features.
- Paste-a-reply on the Quotes screens still uses the old reader without ILMU; only the negotiation loop (Telegram replies) uses the code reader.
- Translations added in `ui/locale-review-fixes.ts` need a native read.

`npm run check` after the fixes: typecheck and boundary lint clean; `Test Files 167 passed | 1 skipped (168)`, `Tests 1336 passed | 9 skipped (1345)` (was 1303 at round 1). Next: review round 2 with a fresh subagent.

## Quote reader v2 (2026-12-06)

After the live run (`result/prototypes/quote-eval/2026-12-06-ilmu-live.md`): `ilmu-mini-v3.3` answered the v1 prompt in a shape the parser dropped (55 of 59 answers), so the reader read 1 price in 58. Rebuilt test-first where a test could come first; the rest mutation-checked by hand (each guard weakened, the named tests must fail): 24 mutants, 23 killed; one survivor kept on purpose (below). Not committed (user's decision). Live report: `result/prototypes/quote-eval/2026-12-06-ilmu-live-v2.md` (+ one JSON per model and a side-by-side JSON).

| # | Problem (live run 1) | Fix (layer) | Test |
|---|---|---|---|
| 1 | Answer shape ignored: bare values, repeated `"evidence"` keys | v2 prompt: the model only copies every price with its words (`prices: [{item, price, words}]`, flat `…Words` fields, two worked examples). Parser (`quote-reader/lib/json.ts`, `answer.ts`) understands every shape ILMU gave, keeps repeated keys in order, accepts a JSON object followed by a note; still refuses any value whose words are not in the message | `quote-reader/tests/fixtures.test.ts`: **170 recorded ILMU answers** (35 v1-shape from run 1, 45 × 3 models v2) with the sample shop's truth: every answer understood, no price kept that is not the truth, a ratchet on prices read (19 / 39 / 37 / 39), tiers held, the injection read as RM 30.00, arrivals right when kept; the GLM "JSON + note" answer (seen red) |
| 2 | Pack prices read as unit prices (16 of 22); another item's price (`flour-caster#B`) | `lib/read.ts`, `lib/words.ts`: a price counts for the item only when the nearest item named before it is that item (`supplier_items` names or code) **and** the model ties it there; per each / kg / packet / outer pack from the words; pack prices ÷ the Supplier's pack in code; a count that differs from `supplier_items` → `pack` hold; "per tub" for a tub item is per unit; a count ("一箱12包") is not money | `tests/read-v2.test.ts` (carton, per kg of a sack, 5 kg tub per kg, pack mismatch, another item's price, codes, model copying our name refused, corrections and crossed-out prices) |
| 3 | Tier read at the wrong tier (`jam-tub5`, the one failure); tiers and SST not held; "harga sampai 30/11" as an arrival; "一箱 24 个" as a minimum | Two prices for the item, or a conditional price the order does not reach → `tiered`; SST in / out / not said detected in three languages (`lib/checks.ts`), not said → `sst`; arrival needs arrival words and never validity words, Chinese weekdays and 下个星期X, "lead time 7 hari"; a minimum needs minimum words | `read-v2.test.ts` (tiers, conditional floor, SST six ways, dates, tin8) |
| 4 | Deterministic reader only used without a key | `setup/reply-reader.ts` `combinedQuoteReader`: ILMU and the code reader read every reply through `supplier_items`; same price → `readBy: both`; different, or ILMU none where code has one → `disagree` hold; ILMU unset / down / late → code alone (its first reading from a Supplier held). A price under a tier / pack / disagree hold is not offered. Code reader: delivery fees and old prices are not prices, "satu" is per unit | `setup/tests/combined-reader.test.ts` (4); `screens/tests/quote-reader-v2.test.ts` (4, shop seam, ILMU adapter on a fake fetch with recorded answers: injection → RM 30.00 `over_limit`, nothing sent; tier held, no counter; disagree held; ILMU down → code reader, first reading held) |
| 5 | Holds reach the loop | `negotiation-loop`: hold kinds `tiered`, `pack`, `sst`, `disagree` (migration `0037`); order: reader's tier/pack/disagree → no price → limit → first price / ±30% → SST → late; `sstHold` option, shop env `STOCKVIA_SST_HOLD=off` | `screens/tests/code-reader.test.ts` (+1: SST held, and not with the switch off; the existing second-reply counter now says "harga termasuk SST") |
| 6 | Report cache thrown away by the Owner's minutes beacon (any write moved `pg_current_snapshot()`) | Migration `0037`: `report_input_changes`, one row per transaction that writes a report input (sales receipts and lines, imports and Undo, products, items, stock movements, purchase orders and lines, Suppliers' prices, festive factors), by a security-definer statement trigger; `workspace.reportVersion()` reads its newest id | `screens/tests/report-cache.test.ts` (+1, seen red: 28 queries after the beacon vs 10 cached): the beacon keeps the cache; an import and its Undo clear it, with the new numbers |

**Live result (final run, 45 replies each, shipped reader)**: wrong-not-held 0 / 0 / 0; correct 38 / 37 / 38; precision 1.000 on all three; recall 0.837 (`ilmu-mini-v3.3`), 0.814 (`ilmu-v3.1`), 0.837 (`ilmu-glm-5.3`); median latency 0.71 / 0.90 / 3.09 s (glm max 14.35 s against the 15 s timeout). **Default stays `ilmu-mini-v3.3`** (pass bar first, then recall, then latency). Live calls for this work: 320 (cap about 600).

**Mutation survivor kept**: leaving the sales tables out of the 0037 trigger list is not caught, because the same import also writes `products` (statement triggers fire even when no row changes), so the cache is still cleared; the per-table list is belt and braces.

**Changed tests (behaviour changed on purpose)**: `parse.test.ts` and `ilmu.test.ts` evidence for dates now carries arrival / validity words ("Can send Tuesday morning", "harga sampai 5 Dec"), readings carry `stated`; `sample-data/tests/switch.test.ts` skips `report_input_changes` like `schema_migrations` (it must record the removal so reports refresh).

### Needs the user's decision
- **SST hold**: only 1 of 45 test replies says SST; with the spec's rule on, 31 of 45 are held for SST and 1 is decided automatically (12 with it off). On by default; `STOCKVIA_SST_HOLD=off` switches it off for the shop. A per-Supplier "prices include SST" setting would keep the check without holding every reply (not built).
- New hold kinds show their English reason on Ready to order (`ui/owner/ready-to-order.tsx` has no zh/ms words for `tiered`, `pack`, `sst`, `disagree`): frontend work.

### Not done, and why
- The Quotes screens' paste-a-reply still calls the ILMU reader without `supplier_items` (no item or pack check there; SST is reported). Only the negotiation loop uses the combined reader.
- `quote-reader/lib/words.ts` repeats some of `setup/lib/reader.ts` (normalising, typo-tolerant names, pack counts): moving the code reader onto the shared words is a refactor for later, not needed for the bar.
- Screenshots and whole exported chats were not run live; no review subagent was run for this change (the caller decides).

`npm run check` after quote reader v2 (bundle regenerated with `0037`): typecheck clean, `no dependency violations found (623 modules, 2299 dependencies cruised)`, `Test Files 172 passed | 1 skipped (173)`, `Tests 1369 passed | 9 skipped (1378)` (was 1338 before this work: +31).

## Round 2 (2026-12-06): 61/100, not passed

A fresh, read-only review subagent ran it on the `stockvia-final-merge` working tree, including the uncommitted quote reader v2. Screenshots are in `pic/reviews/2026-12-06-stockvia-build-r2/`. These scores are the model's estimate, not the judges'.

| Criterion | Score | 80% line | Passed |
|---|---|---|---|
| Working product | 28 / 40 | 32 | no |
| Real-world usefulness | 13 / 30 | 24 | no |
| Creativity | 17 / 20 | 16 | yes |
| Demo | 3 / 10 | 8 | no |

**Seen first-hand.** The app ran in shop mode in a scratchpad copy, on port 3999, with fake secrets and a fetch stub. ILMU was called 0 times.
- `npm run check` passed: 1369 tests passed, 9 skipped (the Postgres parity tests). `npm run build` passed. `npm run simulate` exited 0, but it still runs the old demo day.
- Self-import worked: the sheets, 6 chat exports, the sample-to-real switch (166,688 rows deleted), and real POS data (33,657 lines).
- Telegram webhook:
  - a bad secret returned 401;
  - a used link code was refused;
  - a replayed `update_id` was stored once;
  - a 300 KB body returned 413.
- The injection reply was held. Two phones tapping Yes sent 1 order.
- Over-delivery:
  - 1000 against 640 was refused at the 1.5× cap;
  - 700 against 640 held the extra 60 and left it out of the amount due;
  - keeping the extra made the amount due RM 4,727.60.
- Staff saw no money, and `/owner` redirected Staff away.
- Cron routes, webhooks and upload returned 401 or 403 without the right secret. Cross-role access returned 404.
- The customer pickup order, the door delivery order and Staff's Online flow all went through.

**Unverified:**
- negotiation with live ILMU;
- Postgres or Supabase;
- real Billplz, Lalamove and HitPay signatures;
- Web Push on a phone;
- buying a festival kit end to end;
- a live deployment.

### Important
1. **A held quote is a dead end.** Every held card offers only "No".
   - `enter()` accepts only `unread` and `no_price` holds (`negotiation-loop/lib/loop.ts:376`).
   - "Order at these prices" needs both `offer` and `arrives_on` (`loop.ts:405`, `:544`).
   - The code reader never reads an arrival date, and the combined reader clears the price on non-SST holds (`setup/reply-reader.ts:38`).
   - A later Supplier message on a held round is not read (`loop.ts:218`).
   - `HOLD_WORDS` lacks the `tiered`, `pack`, `sst` and `disagree` holds (`ui/owner/ready-to-order.tsx:57`).
   - No test walks a held card through to an order.
2. **Nobody can order in the sample shop.** It shows "Online ordering opens soon" (`app/shop/page.tsx:36`), so the judges' copy can't show customer order → Staff hold.
3. **Track hard requirements still missing.** There is no live URL, no evidence of a real user, no video, and no Postgres parity run or backup.
4. **The buy list goes stale after a chat import.** `/owner/buy` still shows "RM 0.00 + 19 items without a price" after the limits are computed (the cause is inferred).
5. **The code reader can't read the Supplier's answer to a counter.** In "Cocoa powder 500g RM23.60" the pack size sits in the name, so the reply is `unread`, and the card total keeps the old price.
6. **The payment reason is stale.** After the bank details are saved, the page still says "Why: bank details are not saved" and payment stays manual (`fulfilment/lib/fulfilment.ts:238`).

### Nit
- Money and counts have no thousands separator.
- The home copy says "You send every message", which contradicts the Telegram negotiation.
- `simulate` still runs the old demo day, and there is no shop-mode e2e test.
- Flour and sugar are marked perishable.
- Some product names repeat the size, as in "Mooncake box 4 pcs 4 pcs".
- The chat import takes a tier price as the base price.
- 21–25 notifications are unread at once.
- "asked 6 Suppliers for 280 × butter" is misleading.
- Staff can see the "Connect your shop's data" link.
- There is no 12-hour chase.
- 31 of the 45 replies are held for SST.
- `shopOrigin` falls back to `x-forwarded-host`.
- The "elsewhere" check in `yes()` runs outside the transaction.
- On Staff receiving, "Accepted 600" flashes before the refusal.

## Fixes after build review round 2 (2026-12-06)

Two sessions. The first (about 21:00–21:21, not recorded at the time) fixed most items; the second (from 22:26) checked each of them against a passing test, fixed what was left, and walked the paths in a browser. Each new fix went test-first (seen red, then green); the guards below marked "mutation" were also checked by weakening the guard and seeing the named test fail. Not committed (user's decision).

### Important

| # | Round-2 point | State | Fix (layer) | Evidence |
|---|---|---|---|---|
| 1 | A held quote is a dead end | done | `negotiation-loop`: `enter()` takes every held item whatever held it; the card keeps the read price as the form's start (`suggested`); a later Supplier message on a held order is read and lifts what it answers; "Order at these prices" for every price rule; the code reader reads the arrival day; `HOLD_WORDS` for `tiered`/`pack`/`sst`/`disagree` in en/zh/ms | `screens/tests/held-to-order.test.ts` (15: every hold kind from the held card to one purchase order), `reader-follow-up.test.ts` (arrival day ×3, later message lifts the hold, lowered price re-decided), `ui/owner/plural.test.ts` "every hold has words". Browser (1440): Kakao Prima's first reply held as the code reader's first reading, arrival Wed 9 Dec read, form pre-filled → Save and decide → counter-offer sent → answer read → SST hold → Order at these prices → "Ordered · the order went out" |
| 2 | Nobody can order in the sample shop | done | First session: `STOCKVIA_SAMPLE_ORDERS=1` (judges' copy only): pickup and door orders, never online payment, each order marked `sample` (migration `0039`) and removed by the switch; every customer page says "Sample shop: you can try ordering, but nothing is charged or delivered". **Second session found the documented load path still gave an empty shop**: `npm run sample-shop -- load` (deploy-checklist §2) loads only products and receipts, no Suppliers, stock items, count or chats, so the shop page said "The shop has not put its items on this page yet" and the Buy list "Nothing to buy". New `screens/shop-story.ts` `loadSampleShopForJudges()` loads the whole sample shop through the Owner's own setup steps into the shop's database; `npm run sample-shop -- load-judges` runs it (DATABASE_URL or STOCKVIA_DATA_DIR, so it also answers "how to put the sample shop into Supabase"); refuses a database with the shop's own products | `screens/tests/shop-sample-orders.test.ts` (4), `ui/shop/chrome.test.ts`, `screens/tests/judges-shop.test.ts` (2, seen red: function missing). Browser on a `load-judges` database (390): shop page with products → cart → "Reserved ✓ SV-1041, pay RM 63.80 at the counter"; Staff Online shows SV-1041 with "Set aside behind the counter" |
| 3 | Live URL, real user, video, Postgres parity run, backup | partly | Code part only: `screens/tests/shop-postgres.test.ts` runs migrations 0036–0040 (sample orders and the switch, report inputs by the Owner's role, the 1.5× count refusal, the 12-hour reminder, SST per Supplier, two Yes taps at once) on PGlite every run and on Postgres when `TEST_POSTGRES_URL` is set; the existing parity test already scans every table and function for Supabase's API roles | Green on PGlite (4). **Not run on Postgres**: no Postgres server here; Docker is installed but pulling an image is a download the brief did not allow. Live URL, real user, video and backup need the user |
| 4 | Buy list stale after a chat import | done | Cause (confirmed by mutation): the Owner's memory kept the Buy list until `retailStockVersion` changed, and that read only stock movements; a chat import writes prices without moving stock. First session: `store-core.buyInputsVersion` (stock, Suppliers' prices, quotes, packs). Second session closed one more hole: Keep on a held extra (`decide_extra`) grows a stock row in place, so the version also carries the stock sum | `default-limits.test.ts` "a Buy list opened before the chats were imported is priced after the import" (mutation: version back to stock-only → fails), "a limit saved and confirmed keeps…", "stock that changes in place … moves the Buy list" (seen red). Browser: Buy list "RM 53,742.64 + 1 item without a price" (after a load, not an import while the page was open) |
| 5 | Code reader can't read the answer to a counter | done | `setup/reply-reader.ts`: the item named with the size the shop asked for ("Cocoa powder 500g RM23.60") is a price for one of what was asked | `reader-follow-up.test.ts` "the Supplier's answer to a counter-offer". Browser: "Cocoa powder 500g RM23.60, Dark compound 1kg RM30.80" read, card total RM 36,660.00 → RM 36,260.00, "RM 400.00 less than their first offer" |
| 6 | Stale payment reason after bank details are saved | done | `fulfilment.setBankAccount` pays what waited for the details (Billplz once), the old reason goes; other Suppliers and paid-by-hand stay | `fulfilment.test.ts` "saving the bank details pays what waited for them…". Not walked in the browser (needs Billplz keys) |

### Nits

| Nit | State | Evidence |
|---|---|---|
| Thousands separators | done | `ui/locale.test.ts` "counts carry thousands separators" (not ids, years, codes); `fulfilment.test.ts` "Pay RM 5,340.00"; `ui/owner/format.test.ts` (round-1 RM test, which the first session had overwritten, restored). Browser: "Pay RM 36,260.00 to SMP-Kakao Prima Trading in your bank app (reference PO-0007)" |
| "You send every message" | done | `app/owner/workspace/connections.test.ts` (words follow the Telegram connection, en/zh/ms). Browser: Today names Telegram, no "You send every message" |
| `simulate` and a shop-mode e2e | done (store seam) | `npm run simulate` now starts with the real shop's week (`runShopStory`: setup → priced Buy list → Confirm all → Telegram quotes → held first reading → Yes → reminders → booked in → customer pickup set aside); `screens/tests/shop-story.test.ts`. A Playwright spec for shop mode was not added: the e2e config builds into the app's `.next`, which the user's own server uses; the browser walk was done by hand in a scratch copy |
| Flour and sugar "perishable" | done | `fulfilment.dateWord` (perishable only ≤ 120 days), carried on each journey line; moved out of `ui/` because the boundary lint refused `ui → festival-stock`. `fulfilment/tests/date-word.test.ts`. Browser: cocoa (540 days) "date on the pack" |
| Sizes repeated in names | done | `sample-shop/tests/generate.test.ts` "product names" |
| Tier price as base price on chat import | done | `setup/tests/chat-import.test.ts` "a price only for N cartons and above is history, never the baseline"; `default-limits.test.ts` updated on purpose: butter's baseline is RM 11.83 (RM 473.20 a carton of 40), not the 5-carton RM 11.60 |
| Notification flood | done | `screens/tests/bell-alerts.test.ts`, `ui/alert-copy.test.ts`, `app/api-routes.test.ts` "one line per kind". Browser: bell 2 unread ("Purchase draft · 5 items", "Today's POS export is missing"), was 21–25 |
| "asked 6 Suppliers for 280 × butter" | done | `ui/owner/plural.test.ts` ("asked them to quote … · 5 other Suppliers were asked too") |
| Staff see "Connect your shop's data" | done | `ui/demo-banner.test.ts`. Browser (Staff, 390): "Sample data" with no link |
| 12-hour chase | done | `screens/tests/chase.test.ts` (3), migration `0038`, `/api/jobs/chase` (cron secret: `push-and-jobs.test.ts`); `agent/tests/prepares-never-sends.test.ts` updated for `chaseMessage` (it only prepares text) |
| 31 of 45 replies held for SST | done (rule changed) | Cause: the rule held every reply that did not mention SST, and Suppliers almost never do (1 of 45). The spec's check stays, once per Supplier: migration `0040` `suppliers.sst_basis`, set when a reply says SST in or out, or when the Owner orders at a price held for SST; then their replies without SST are not held. Card words say so (en/zh/ms). `screens/tests/sst-per-supplier.test.ts` (3, seen red). Effect on the 45-reply eval not re-measured (needs live ILMU): by construction each Supplier's first unstated reply is still held once (inference) |
| `shopOrigin` falls back to `x-forwarded-host` | done | `app/shop-mode.test.ts` (origin only from `STOCKVIA_SHOP_URL`; production refuses to start without it) |
| "elsewhere" check in `yes()` outside the transaction | done | Moved inside the transaction behind a lock on the round. `shop-postgres.test.ts` "two Yes taps at once…" passes on PGlite, where the race cannot happen; it can only fail on Postgres, which was not run |
| "Accepted 600" flash on Staff receiving | done | Over 1.5 × is refused when the count is chosen. `shop-fulfilment.test.ts` "a count over 1.5 × the order is refused at the count" |

### SQL changed
Migrations `0037`–`0039` (first session) and `0040_supplier_sst.sql` (one nullable column with a check); bundle regenerated. All run on PGlite only.

### Browser walk (second session)
Production build of a scratch copy (no `.env*` copied, so no ILMU key), shop mode, `load-judges` database, port 3999, fake secrets, a fetch stub that answers Telegram's Bot API locally and refuses anything else (4 stubbed `sendMessage`, 0 other outside calls), and the browser blocked from any non-localhost address. Owner at 1440 and 390, customer and Staff at 390; no horizontal scroll at 390. The scratch server was stopped afterwards; the main session reports its own port-3999 server and the user's port-3000 server were stopped from outside in that time, and this session's cleanup used a pattern match that may have caused it (see the report to the main session).

### Not done, and why
- Live URL, real user, video, backup, and a parity run on a real Postgres or Supabase: need the user (and a Postgres server).
- A Playwright shop-mode spec (see above).
- Payment reason after bank details: not walked in the browser (Billplz keys).
- Seen while walking, not fixed: on the counter's answer "Cocoa powder 1kg RM44.00" was ignored because that item had been proposed (not countered), so a lower unprompted price is not taken; the `sample-shop -- load` command still exists for the cross-checks and loads an empty shop.
- Another session added `app/scripts/telegram-poll.ts` and the `telegram:poll` script in `package.json` during this work; untouched here.

`npm run check` after these fixes: typecheck clean, `no dependency violations found (639 modules, 2370 dependencies cruised)`, `Test Files 185 passed | 1 skipped (186)`, `Tests 1445 passed | 9 skipped (1454)` (was 1369 at round 2); the last test added afterwards ("two Yes taps at once") passes in its file (4 of 4). The first check of this session found the first session's work red: 2 boundary violations and 5 failing tests, all fixed here. `npm run simulate` exits 0 and starts with the real shop's week. Next: review round 3 with a fresh subagent (the main session starts it).

## Round 3 (2026-12-07): 63/100, not passed

Screenshots: `pic/reviews/2026-12-06-stockvia-build-r3/`.

| Criterion | Score |
|---|---|
| Working product | 30/40 |
| Real-world usefulness | 12/30 |
| Creativity | 17/20 |
| Demo | 4/10 |

Run first-hand:
- `npm run check`: typecheck and dependency-cruiser clean; 1553 passed, 9 skipped, 1 failed. The failure was the migrations-bundle test, hit while another session added 0042; rerun alone, 11/11 passed.
- `npm run simulate`: exit 0.
- A production build ran on port 3993, with a Telegram stub and no outside calls. The real-shop week was walked: Telegram linking, asks, 5 kinds of reply, held cards, the stop switch, a double Yes, booking-in validation, Staff PIN, the POS import and the Owner's self-import of 56,045 rows.

Round-2 fixes verified: the held card works end to end, and replies to a counter are read. The others hold too, except where marked unverified.

Important:
1. Track hard requirements are open: a live URL, real-user evidence, a video, and committing the work.
2. A Supplier's correction after the offer is ignored. A message arriving while the order waits for the Yes is stored but not read, and Yes orders at the withdrawn price, out-of-stock line included. A message after ordering raises no alert. Cause: `loop.ts` `replied()` handles only asked, countered and held.
3. Shop mode still serves the old purchasing path:
   - Compare quotes, the messages page and Needs you are reachable;
   - Needs you shows the Penang demo and "Nothing needs you" while Ready has 3 cards;
   - draft POs can still be used.
4. The POS import accepts future-dated rows. One 2027-01-01 row moved "sales up to" to 1 Jan 2027, and the buy list dropped from 4 items to 1.

Nits:
- The first-reading hold is skipped when the first message had no price.
- "Saved vs first offer" counts the Owner's correction of a misreading.
- Waste quantity is not capped at the batch.
- The order list's "to pay" differs from the payable.
- The shift report is stale.
- The buy list orders a full case for a 0.001 shortfall.
- Reader gaps: English names, "sekilo", "same price", "habis stok"; SST holds are not cleared; prices with and without SST are compared directly.
- Plurals.
- The setup sheets save on read.
- The Staff home shows an empty shelf-check card.
- A double Ask hides the first result.
- An empty shop says "picked Festival Kits".
- No reading count on Suppliers (ticket 19).

## Fixes after build review round 3 (2026-12-07)

All test-first, at the shop store's seam (`openShopStore`) and the bakery's import seam.

1. **A Supplier who writes again is never ignored** (important 2). `negotiation-loop/lib/loop.ts`:
   - `replied()` now also reads an order waiting for the Yes. A new price they name is decided again: a higher one is held as `over_first_offer`, a lower one is taken.
   - A message with no new price (out of stock, "tak dapat", a photo) holds the whole order as the new kind `new_message`: "{supplier} wrote again after this order was ready. Read their message, then decide." "Order at these prices" stays available.
   - `yes()` first reads any message of theirs that no order has read yet, then refuses: "… wrote again: read their message on the card, then decide".
   - A message after the order is placed (within 7 days, not read by a later round) puts a new bell alert `supplier` ("Supplier message · Wrote after your order") linking to the conversation.
   - Tests: `screens/tests/wrote-again.test.ts` (4).
2. **One purchasing path in shop mode** (important 3).
   - `app/owner/old-purchasing.ts` sends Compare quotes, a negotiation, its reply page, Add a quote and Needs you to Ready to order.
   - Messages lists Returns only. `markSent` and `useComparison` refuse an order draft in shop mode.
   - Today's assistant button and Buy's Next go to Ready to order.
   - Tests: `app/shop-owner-pages.test.ts` (4 new).
3. **Future-dated POS rows** (important 4). `sales/index.ts`: a row dated after tomorrow (the shop's day of the import) is skipped with `sold_at "…" is after tomorrow (…): is the POS clock right?`, holds its receipt, and does not extend the covered days. Tomorrow is still allowed. Test: `day/tests/future-sales.test.ts`.
4. **Nits**:
   - The code reader's first-price hold counts only a reading that had a price. Read events now carry `counts.prices`, so a first message without a price no longer skips the check.
   - A price the Owner types before any counter is their first offer, so a correction never shows as saved.
   - Tests: 2 new in `held-to-order.test.ts`.
5. New strings in `ui/locale-build-r3.ts` (Chinese and Malay), spread into `locale.ts`.

Not fixed: important 1 (live URL, real users, video, commit: these need the user), and nits 7–17 (waste quantity per lot needs a migration, shift-report staleness, case rounding, reader coverage, plurals, setup sheets, Staff home card, double Ask, empty-shop copy, ticket 19).

Checks after these fixes (2026-12-07):
- `tsc --noEmit` is clean, and dependency-cruiser finds no violations (677 modules).
- `npm run check`: 1550 passed, 14 failed. Twelve failures took 30–66 s each, timeouts under load while other sessions were testing. The other two were the new `held-to-order` tests, which were red when the run started.
- All 17 failing files rerun alone (`--maxWorkers=2`): 109/109 passed.
- No build review round 4 was run after these fixes.
