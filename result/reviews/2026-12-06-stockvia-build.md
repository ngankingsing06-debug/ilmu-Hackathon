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
