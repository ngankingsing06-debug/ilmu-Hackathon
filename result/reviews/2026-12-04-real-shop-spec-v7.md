# Review loop: `stockvia-real-shop-spec.md` v7 (with ADR-0011 and the customer-shop designs)

Champion standard (CLAUDE.md). Each round is done by a fresh, read-only review subagent. Screenshots: `pic/reviews/2026-12-04-real-shop-spec-v7-r<N>/`.

## Round 1 (2026-12-04): 75/100, not passed

| Criterion | Max | Score if the spec is carried out | Pass line | Today's code |
|---|---|---|---|---|
| Working product | 40 | 29 | 32 | ~23 |
| Real-world usefulness | 30 | 22 | 24 | ~6 |
| Creativity | 20 | 17 ✓ | 16 | ~12 |
| Demo | 10 | 7 | 8 | ~5 |
| **Total** | 100 | **75** | | ~46 |

Baseline checked first-hand by the reviewer: `tsc`, `depcruise` clean; Vitest **660 passed, 8 skipped** (the spec's "609" was stale); `npm run simulate` exits 0 but still runs the old bakery story.

Code claims checked (file:line, all correct): pinned date `screens/index.ts:290,295`; only `openDemoStore` (`:283`); Buy list one day `owner.ts:275,375`; `planning.reorder` only in a test, `REVIEW_DAYS=1` `planning.ts:45`; unlinked product throws `orders.ts:260`; `chooseRole` signs any role `app/actions.ts:12-24`; expiry trigger `0016:29-41`; integer quantities `sales/index.ts:130`; ILMU 15 s `quote-reader/ilmu.ts:26`; `set local role` per transaction `db/lib/open.ts:77`; one `SESSION_SECRET` for both signers. Imprecise: the roles are `rotipilot_owner` / `rotipilot_staff` (`open.ts:29`). Missing: `openPostgres` runs `migrate()` at every cold start under a session-level `pg_advisory_lock` (`postgres.ts:28,44`); pool `max: 5` (`:50`).

### Gaps (by impact)
1. **[important] Scope and schedule**: 66–85 h; the never-cut set (40–54 h) protects the HitPay flow the real shop probably cannot use before 8 Dec, while M4 (the core ILMU use) is cuttable; line 464 vs 468 contradiction; M0 number stale; no go and no design approval yet. Fix: real-shop M8-lite (page, sets, pickup, pay at pickup, Staff tab) never cut; M8b/M8c demo-first, switched on when HitPay is approved; M4 never cut.
2. **[important] No demand and no design for the mode the real shop will run**: Facts 6 unanswered, nobody brings customers to the page, no pay-at-pickup / no-show / checking-payment screens.
3. **[important] Stale demo sandbox** on another Vercel instance: add a journal sequence check and replay before every read, serialise one visitor's actions, test with two instances.
4. **[important] Migrations through the transaction pooler** with a session advisory lock can hang cold starts: migrate out of band via the session pooler (5432), `migrate: false` in shop mode, `max: 1`, restore drill on local Postgres (free plan has 2 projects).
5. **[important] "3 best" rule underspecified**: pickup always wins "cheapest"; price per day saved divides by zero; label "10″ box" not in the cart. Fix: pickup as a fixed line, fastest and cheapest among deliveries, a defined third rule, labels only when true, edge-case table tests.
6. **[important] Lalamove needs coordinates**; no postcode-centroid source; checkout design has no address field. Fix: name and assess a source; take the address before Lalamove quotes; re-quote on the real point before payment.
7. **[important] Double or missing counts**: online orders mined and then mined again from the POS receipt; reservations that never end if Staff never ring up; set prices not in the POS break total matching; other channels (Shopee, Lazada) missing from Facts needed.
8. **[important] HitPay unlikely live before 8 Dec**: check MYR in sandbox first; `expires_after` 30 minutes; minimum basket or no FPX on small baskets (RM 2.50 flat).
9. **[important] Refund wording wrong for DuitNow** (screens 4 and 7, the draft message).
10. **[important] Chilled goods by motorcycle and an unbacked AI claim** ("so the butter stays cool"); model in the checkout path with no timeout.
11. **[important] RM on a Staff screen** (screen 6), against DESIGN.md §2; make it a test. Register the HitPay webhook in the dashboard instead of the deprecated per-request field.
12. [nit] "Only the webhook marks paid" as a database rule (`mark_paid` security definer; no update grant on status).
13. [nit] The model's per-option line adds latency and risk.
14. [nit] Design inconsistencies (tart mould × 50 vs limit 20; tappable-looking progress; "Same day" vs "Same day only"; product photos; selling price source).
15. [nit] M5 statistics too much for 6–7 h; sets of 3 stratification unstated; shelf-card self-proving.
16. [nit] ADR-0006, ADR-0004, ADR-0010 and `proposal.md` / `企划书.md` not updated.
17. [nit] EasyParcel and Lalamove accounts belong in the shop's name; a domain for customer trust.

### Security and real-world risks
S1 High: Staff PIN on the public internet now guards customer data; device enrolment assumed but not built. S2 High: migration lock (gap 4). S3 Medium: pay-at-pickup holds abused from rotating IPs. S4 Medium: bots exhausting carrier quote quotas. S5 Low: invalid webhooks filling the database. S6 Low: status token in URLs and logs. S7 Low–Medium: HitPay key can refund. S8 High for the demo: stale sandbox. S9 Medium: customers' data in the video, no processing agreement, chat exports kept. S10 Medium: melted chilled goods. S11 Medium: commercial use on Hobby if Pro is declined. S12 Medium: online sales double or missing.

Outside the spec's reach: whether the Owner buys and the shop opens on 6–7 Dec; HitPay approval time; whether 4 people start and their skills; the POS format; the ILMU key; whether customers come.

Reviewer: 233,755 tokens; read-only; skills `G/engineering/code-review` (spec axis), `S/agent-environment-design`.

### Fixes made after round 1 (spec v7.1)
1. Scope: two modes behind `online_payment_live`; the real shop this week runs pickup + pay at the counter; M8b (delivery) and M8c (HitPay) are demo-first and switch on when HitPay is approved. Never cut = M0–M4 + M8a (42–55 h), M4 added; contradiction removed; M0 now 660/8; load restated against the go time; new cut order.
2. Demand and design: Facts 6 and 11 moved into M-1; the Owner shares the shop link with one set on Sat evening (2 min, in the burden account); new design board `pic/stockvia-shop-3-real-week.png` (reserve for pickup, reserved + no-show rule, checking payment, Staff pickup at the counter, Owner share and count check).
3. Demo journal: sequence numbers, catch-up replay on every request, synchronous write, per-visitor row lock, two-instance test.
4. Migrations as a deploy step through the session pooler, `migrate: false` and `max: 1` in shop mode; restore drill on local Postgres.
5. Delivery pick fully defined (pickup as its own line; fastest, cheapest, another carrier; ties; fewer options); edge-case table tests; labels only when true.
6. Lalamove quoted only after the street address, geocoded by a service assessed in `research/` first; quoted on the real point before payment; address field added to the design.
7. Counting once: POS note or items-ignoring-total matching; matched POS receipt left out of mining; 3-day release with an Owner line; other channels in Facts needed 11.
8. HitPay: MYR sandbox check first; `expires_after` 30 minutes; FPX only from RM 50; webhook registered in the dashboard.
9. Refund way chosen by payment method (DuitNow by bank transfer); neutral customer promise; message sent only after "Refunded"; DuitNow refund minutes in the burden account.
10. Chilled goods: Lalamove only on trips of 60 minutes or less with insulated bag, ice pack and fee; otherwise pickup. No model call in checkout; option lines are code templates.
11. No money on Staff screens (design fixed) and a test that fails on "RM" in any Staff screen.
12. `mark_paid` security-definer function is the only path to paid; no app role can update status; grants test.
14. Design nits fixed (tart mould × 20, read-only timeline, "Same day only", photos by the team at setup, prices from the POS product list).
15. M5 ships pairs; sets of 3 are stretch and stratified by week; published sets cannot prove themselves.
16. ADR-0004, 0006, 0010, 0011 updated; `proposal.md` and `企划书.md` carry a note pointing to the current spec.
17. HitPay, EasyParcel and Lalamove in the shop's name; optional domain in Decisions.
Security: S1 Staff device enrolment by one-time link, no name list on unenrolled devices, caps for Staff; S3 pickup hold until closing, 1 open pickup order per phone and device, pick on arrival; S4 quote route gated by cart, postcode check, rate limits, cache; S5 invalid signatures counted per hour; S6 status token after `#`, return URL carries a short nonce; S7 HitPay calls logged, restricted key checked; S9 beat 4a always a labelled demo with a team order, processing agreement in the consent form, chat exports deleted within 24 h; S11 Pro decision before go-live.

## Round 2 (2026-12-04): 77/100, not passed

| Criterion | Max | Score | Pass line |
|---|---|---|---|
| Working product | 40 | 30 | 32 ✗ |
| Real-world usefulness | 30 | 22 | 24 ✗ |
| Creativity | 20 | 17 ✓ | 16 |
| Demo | 10 | 8 ✓ | 8 |
| **Total** | 100 | **77** | |

Baseline first-hand: `npm run check` 660 passed / 8 skipped; `npm run simulate` exits 0 (still the bakery story); the three PNGs match a fresh render pixel for pixel. Round 1 fixes checked one by one: all present; new issues below. Code check: "every request runs in one transaction" is inaccurate, each `Session.query` opens its own transaction with about 7 round trips (`open.ts:77-95`); 25 files import `demo-store`, not 23; the demo journal refuses visitor ids a process has never seen (`sandboxes.ts`).

### Gaps
1. **[important]** No executable schedule for the next 30 hours: go-time arithmetic inconsistent; setup-evening team work unscheduled and in no total.
2. **[important]** Never-cut M8a depends on cuttable M5 (set publishing); the designs publish a 3-item set while the spec ships pairs.
3. **[important]** 3-day "not in POS" release conflicts with weekly uploads: weekly false alarms and double counting when the import arrives later.
4. **[important]** Consent comes after the data (M-1 exports on Fri, consent on setup day).
5. **[important]** The user's Q45 choice (delivery options) became demo-only in the real shop without a recorded user decision.
6. **[important]** "Items set aside" is false: nobody sets them aside and the POS can sell the last unit.
7. [nit now, important later] DuitNow refund to the order phone may reach the wrong person; customer message channel undefined.
8–20. [nits] Vercel 4.5 MB body limit vs 5 MB uploads; Hobby keeps logs 1 hour; who may EXECUTE `mark_paid`; "Back Thu" from a draft; demo admission on a new instance; per-query transactions and latency; design and spec mismatches (held until 6 pm vs open till 7, ring-up moment, box price, "handed over Fri", address label, "Offer 2D nozzle", input border contrast); POS refunds and voids hide receipts; document drift (ADR-0010, ADR-0011, GLOSSARY, title); third parties missing from the privacy notice; no empty state when no rule passes; backup job needs the session pooler (IPv4) and the demo cleanup belongs to the demo project; lost order link.

### Security and real-world risks
Consent before data (Medium); false "not in POS" and double counting (Medium); wasted pickup trip (Medium); DuitNow refund to the wrong person (Medium, once online); pickup-hold spam under CGNAT (Low–Medium); leaked upload link posting fake sales (Low–Medium); `mark_paid` executable by an app role (Low); Hobby demo exhausting quota during judging (Low–Medium); invisible errors (Low); customer contact on a shared POS-computer Staff session (Low–Medium); uploads over 4.5 MB (Low); sequential order numbers (Low); third parties missing from the privacy notice (Low–Medium).

Reviewer: read-only; skills `G/engineering/code-review` (spec axis), `S/agent-environment-design`.

### Fixes made after round 2 (spec v7.2)
1. Schedule: a "what ships for each go time" table (Fri 13:00 / 16:00 / 20:00 / Sat 09:00), freeze 3 hours after the go, a setup-evening run sheet (who, what, minutes) and 6–8 team hours added to the never-cut total.
2. Pair mining and one-tap pair publishing moved into never-cut (about 3 h; total 45–58 h); sets are pairs only; empty state when no rule passes; designs now publish the tin + board pair (RM 30.20, save RM 1.60) and prices follow through every screen.
3. Release only when a POS import covering completion + 1 day has no match; matching continues after release and a late match is left out of stock and mining; test named.
4. The Owner's short written consent comes first in M-1, before any data is shared.
5. Delivery in the real shop this week added to Decisions for the user with three options (recommended: pickup only until HitPay is approved). ADR-0010 added to Decisions.
6. "Set aside" is honest: Stockvia holds the count, Staff tap "Set aside behind the counter", the customer page says which state it is in and shows a short item at once; GLOSSARY updated.
7. DuitNow refund: name check in the bank app, "Call first", message on My order plus an optional wa.me draft from the Owner's phone.
8–20: 4 MB upload cap and direct signed photo uploads; `app_errors` table instead of 1-hour logs, usage alert on the demo; `rotipilot_payments` is the only role with EXECUTE on `mark_paid`; "Back Thu" only from sent orders; journal table as visitor registry; per-query transaction claim corrected and latency measured in M2; design mismatches fixed (closing 7 pm, ring-up on completion, box price, "Sun" not "Fri", "Address", "Call first" instead of an undefined swap, input borders `--gray-500`); POS refunds and voids posted as returns instead of hiding the receipt; ADR-0011 and GLOSSARY drift fixed, title v7.2; privacy notice names Vercel and, when online mode is on, HitPay, couriers, Lalamove and the geocoder; backup through the session pooler, demo cleanup on the demo project; order number shown large for a lost link.
Security table: 50% unpaid-hold cap includes pickup holds; upload imports listed with Undo; demo usage alert; sequential order numbers accepted (low volumes, not sensitive).

## Round 3 (2026-12-04): 77/100, not passed

| Criterion | Max | Score | Pass line |
|---|---|---|---|
| Working product | 40 | 30 | 32 ✗ |
| Real-world usefulness | 30 | 22 | 24 ✗ |
| Creativity | 20 | 17 ✓ | 16 |
| Demo | 10 | 8 ✓ | 8 |
| **Total** | 100 | **77** | |

Baseline: designs match a fresh render pixel for pixel; all 13 screens looked at; `npm run check` not re-run (would write caches). Code claims all correct. New from code: `app/signed.ts:13-16` falls back to a random per-process key when `SESSION_SECRET` is missing (random sign-outs on Vercel).

### Gaps
1. **[important, verified by running `forecastProduct`]** Retail forecast over-orders slow items: `sales.history` returns only selling days (`sales/index.ts:242-245`) and the forecast takes the median over them (`forecast/lib/forecast.ts:104-133`); 1 unit on 2 of 8 Tuesdays forecasts 1, not 0.25. Feeds the Buy list, the push, projected stock and the page's availability.
2. **[important]** A pay-at-pickup set cannot be charged at the promised price: the POS does not know the set discount and Staff screens may show no RM.
3. **[important]** Schedule does not fit any go time still possible; no order inside never-cut; Fri 13:00 row and the 15:00 freeze already passed.
4. **[important]** New purchasing-side screens (sign-in, Staff enrolment, upload page, shift report, morning line, booking-in, setup check, chat upload) have no designs; design-first rule blocks them.
5. **[important]** Counting once: stale "3-day" and "items and total" lines; a POS receipt with extra items never matches (double count for good); single-item orders match the wrong walk-in receipt.
6. **[important]** Screen 1 still shows a 3-item "Often together" set with no evidence.
7. **[important, security]** Shop data (POS CSVs, Supplier sheet, chat exports) could be committed to the repository made public with full history.
8–15. [nits] Night-time pickup holds; hard cap unenforceable in the schedule; hosting until the January finals; 5.03% discount over the 5% cap; Lalamove trip time from distance, EasyParcel refresh token; pickup by guessed order number; Supplier voice notes and PDFs, ILMU as a processor; glossary, simulate story, idle definition, stale web prices, undo estimate, Staff tab bar.

### Security and real-world risks
S1 High shop data in a public history; S2 High inflated forecast; S3 Medium set price at the counter; S4 Medium double counting with extra items; S5 Medium paid pickup collected by a guessed number; S6 Low–Medium bot holds behind CGNAT; S7 Medium chilled trip time; S8 Medium missing `SESSION_SECRET`; S9 Low–Medium initial password never changed; S10 Low ILMU not named as processor; S11 Low–Medium demo quota; S12 Low–Medium no hosting plan to the finals.

Reviewer: read-only; ran one scratch script calling the real `forecastProduct`; skills `G/engineering/code-review` (spec axis), `S/agent-environment-design`.

User decision during round 3: delivery in the real shop this week is **the shop's own delivery, paid at the door** (Decision 5, option b).

### Fixes made after round 3 (spec v7.3)
1. Retail forecast fix in M1a: days without a sale count as 0; 8-week mean per day or Croston/SBA for intermittent items; two tests (+2 h).
2. Set price at the counter: publishing a set creates a POS bundle or discount key; Staff screens show "Collect RM … · POS key" (user decision Q47: only the amount to collect may appear on Staff screens; DESIGN.md §2 amended; test for any other RM or cost field); without a POS key, sets are online-payment only.
3. Schedule: "where things stand" stated; never-cut ranked in 4 tiers; M2 split into M2-shop (never cut) and M2-demo; demo-only work continues after the cut-off to Mon 18:00; per-person arithmetic per go time (Fri 16:00, Fri 20:00, Sat 09:00, later); Fri 13:00 row removed.
4. New design board `pic/stockvia-shop-4-purchasing.png` (9 screens) added to Decision 1.
5. Counting once: match a receipt that contains all of the order's lines (supersets allowed), closest ring-up; ambiguous matches go to the Owner; order lines subtracted for mining; stale "3-day" and "items and total" lines fixed; tests.
6. "Piping starter" relabelled "Shop bundle" with no mining claim; own bundles allowed with that label.
7. Shop data outside the repository; pre-commit and CI pattern checks; history scan before going public.
Nits: night and closed-day pickup holds; hard-cap breach reported honestly, daily home-page minute counted; hosting plan to the January finals; set price rounded up to 10 sen so the saving stays within the cap (RM 30.30, save RM 1.50, all screens updated); Lalamove trip-time rule and packing-ready time; EasyParcel refresh token in secrets; pickup code; Supplier voice notes and PDFs; ILMU named as a processor; GLOSSARY terms added; simulate gains a retail day (demo-only work); idle = no input; product list re-read each upload; undo estimate in M3; Staff tab bar Today + Online in the real shop.
Security: `SESSION_SECRET` must exist in shop mode (test); forced password change at first sign-in; optional Turnstile if abuse appears.
User decisions recorded: Q46 (the shop's own delivery paid at the door, plus pickup, this week) and Q47 (Staff screens may show the amount to collect only); ADR-0011 addendum; door delivery added to the spec and to boards 3 and 4.

## Round 4 (2026-12-04): 79/100, not passed

| Criterion | Max | Score | Pass line |
|---|---|---|---|
| Working product | 40 | 31 | 32 ✗ |
| Real-world usefulness | 30 | 23 | 24 ✗ |
| Creativity | 20 | 17 ✓ | 16 |
| Demo | 10 | 8 ✓ | 8 |
| **Total** | 100 | **79** | |

Baseline first-hand: `tsc` exit 0; depcruise clean; Vitest **665 passed, 8 skipped**; four boards pixel-identical to a fresh render; all 22 screens and their arithmetic checked (all correct). Code claims all correct; `0010_supabase.sql` already grants the roles to `current_user` (new roles need the same).

### Gaps
1. **[important]** The forecast fix is anchored to `stock_started_on`, which falls after all imported history, so no history day is zero-filled; fix with the imports' covered date ranges, excluding closed and stock-out days.
2. **[important]** Q46/Q47 only half carried through: stale lines (summary, Solution, the "no RM" test, the "pickup only" test, HitPay-down row), no door status, tender, set-aside or pickup-code fields in `online_orders`, no door user stories, Playwright path, end-to-end check or failure rows.
3. **[important]** Ring-up for in-person payment undefined: an "Online" tender for cash pickups skews the drawer; ringing up door orders at packing leaves phantom sales on "Not home".
4. **[important]** The real-use window is CNY stock-up season and the history has no CNY; the Buy list will under-suggest exactly what the Owner is buying. `festive_days` exists (`planning.ts:114-130`).
5. **[important, partly outside the spec]** Schedule at its limit; critical path on A; M5 under-estimated (5–6 h).
6. **[important]** Door-payment fraud controls thin: DuitNow success screens reconciled only as a day total; prank orders.
7–12. [nits] Screen 3 Lalamove time against the spec's rule; Staff enrolment link used up by previews or opened in Safari; stale text (header, Vercel line, Pro seats, freeze time, M0 count, ADR-0006, ADR-0011); share message vs the POS-key rule and door delivery; daily uploads during the live days; rate limit on the status-check route.

Security: forecast (High), CNY (High), POS drawer and stock drift (Medium–High), fake DuitNow screen (Medium), prank orders (Medium), stale test lines (Medium), enrolment link (Low–Medium), HitPay key refund rights (Low–Medium), status route amplification (Low), Pro seats (Low), role grants on Supabase (Low), addresses on Staff phones (Low).

Reviewer: read-only; ran `tsc`, `vitest --cache=false`, `depcruise`, `render.py` into the scratchpad; skills `G/engineering/code-review` (spec axis), `S/agent-environment-design`.

### Fixes made after round 4 (spec v7.4)
1. Forecast zero-fill anchored to each import's covered date range (not `stock_started_on`), excluding closed days and post-start stock-out days; tests run on pre-start history.
2. Q46/Q47 carried through: summary and Solution lines, the "only amount to collect" test, the "online off" test (pickup and door), the HitPay-down row; `online_orders` gains door statuses, tender, pickup code, `set_aside_at`, `rung_up_at` (published at the freeze); door user stories (44a, 47b); Playwright door path; door rows in the failure table; door step in the setup end-to-end check.
3. Ring-up with the real tender when the money is taken: pickup at handover, door orders on return from the run (never for "Not home"), "Online" tender only for HitPay; screens 12 and 22 show it; tests.
4. CNY: setup asks the festive uplift per category into `festive_days` (or measures it if the export reaches January); Buy list and morning line show the banner (screen 17); the real-use quote round is the CNY stock-up round; video beat 3 uses it; Facts needed 15.
5. Schedule: Fri 16:00 marked "at the limit, no slack"; D pairs with A on the `openShopStore` page migration from the freeze; M5 pairs re-estimated 5–6 h with a closed-form Mantel–Haenszel first version; M8a goes live Sun 12:00; total 74–94 h.
6. Door fraud: the Owner ticks each DuitNow stop against the bank app (screen 13); the first door order from any phone is confirmed by a Staff call.
Nits: screen 3 address and time follow the trip rule (47400, about 3:00 pm); enrolment link used only by a tap, 6-digit code for iPhone (screen 15); stale header, Vercel line, single Pro seat with recovery codes, freeze time, M0 = 665, ADR-0006 (Supabase role grants, `rotipilot_payments`), ADR-0011 (4 boards, tender rule); share message names pickup and door delivery and a set only if it has a POS key; daily uploads on Sun–Mon; status-check route rate-limited; new roles granted to the connecting user.

## Round 5 (2026-12-04): 79/100, not passed

| Criterion | Max | Score | Pass line |
|---|---|---|---|
| Working product | 40 | 31 | 32 ✗ |
| Real-world usefulness | 30 | 23 | 24 ✗ |
| Creativity | 20 | 17 ✓ | 16 |
| Demo | 10 | 8 ✓ | 8 |
| **Total** | 100 | **79** | |

Baseline first-hand: `tsc` exit 0; depcruise clean; Vitest 673 tests, 662 passed, 3 failed with PGlite WASM out-of-memory under machine pressure, and the 3 files pass when re-run alone (so 665 pass / 8 skipped holds); `npm run simulate` exits 0; four boards pixel-identical; all 22 screens' arithmetic correct. All round-4 fixes present. One wrong code claim: `festive_days` is one factor per day for all products (`0004_planning_and_purchasing.sql:4-8`, `planning.ts:118-133`), so a per-category CNY uplift cannot be stored there.

### Gaps
1. **[important]** Durable `agent_events`, the minutes beacon, the shift report and the after-upload run are not in the never-cut tiers; events not logged on 6–7 Dec cannot be rebuilt (proof of use, hard cap, video beat 5).
2. **[important]** CNY uplift described against a table that cannot hold it, and a 10-day Buy-list horizon under-suggests a season buy.
3. **[important]** The delivery plan contradicts itself about M8a and the never-cut set (cut-off line, table heading, Sat run-sheet items that need the Sun page, D's load).
4. **[important]** Nobody is told when an online order arrives (no alert; POS session signs out after 15 minutes idle).
5. **[important]** No safety stock or service level for intermittent, lumpy demand; `ingredients.buffer_quantity` exists but stays 0.
6. **[important, cheap]** No online-seller disclosures on the live shop page (business name and registration, address, terms, delivery and refund policy) [requirement unverified against the regulation text].
7–15. [nits] Lost updates on Owner-memory documents; delivery fee never rung up; hashed 4-digit pickup code is pointless; no order status transition table; rider price rule disagrees; stop order disagrees; screen 9 lacks an address state and screen 8 the POS key; document drift (ADR-0011 body, proposal pointer, "v7.3", 07:30 vs 07:00–08:00, "chases Suppliers" overclaims, DESIGN.md tokens, amber for an informational banner, no DuitNow-at-counter tender); product-list re-export not in the burden account.

### Security and real-world risks
R1 High proof of use not logged; R2 High CNY factor; R3 Medium–High missed online orders; R4 Medium stock-outs; R5 Medium missing disclosures; R6 Medium contradictory schedule; R7 Low–Medium lost updates; R8 Low–Medium drawer off by delivery fees; R9 Medium live-shop screenshots reaching the public repository through `pic/reviews/`; R10 Low–Medium PGlite out of memory; R11 Low Pro single-seat deploys; R12 Low backups keep customer data 14 days past deletion.

Reviewer: read-only; ran `tsc`, depcruise, Vitest (`--cache=false`), `npm run simulate`, `render.py` into the scratchpad; skills `G/engineering/code-review` (spec axis), `S/agent-environment-design`.

### Fixes made after round 5 (spec v7.5, not reviewed)
1. Durable `agent_events` and the minutes beacon in tier 1 (logging from M3 and M4 from day one); a minimal after-upload run (projected stock, pre-drafted requests) in tier 2.
2. Code claim corrected: `festive_days` is per day for all products; M1a adds `festive_uplifts(category, from, to, factor)` read per product category, and a CNY season buy (today to CNY × uplift, minus stock and stock on order); Facts needed 16; screen 17 shows it with a gold card.
3. Schedule made consistent: tiers 1–3 by Sat 15:00; M8a the only real-shop work after the cut-off, live Sun 12:00; table renamed "All milestones"; shop-page checks moved to a Sun 11:00 run-sheet row; per-person loads reassigned (B takes M1a's service level and CNY work); total 81–101 h.
4. New-order Web Push to enrolled Staff phones and the Owner with no personal data; Owner line and second push when an order is not set aside after 30 minutes (screen 5 note).
5. Service level: order up to the 90% quantile over lead time plus order cycle (Poisson for Croston items, mean + 1.28σ otherwise), Owner can raise it per item; test.
6. Seller disclosures (business name and SSM number, address, phone, terms, delivery and refund policy) in three languages, to be checked against the ETT Regulations 2012 and HitPay's checklist (screen 9 footer).
Nits: versioned Owner-memory documents with compare-and-set; POS Delivery key for the fee (screen 22); pickup code derived by HMAC from the status token; status transition table enforced in the definer functions; any Lalamove price rise goes to the Owner; stops in postcode order; screen 9 address cue, screen 8 POS key; ADR-0011 body, proposal pointers v7.5, "where things stand", freeze heading, morning-push times, "drafts a reminder" instead of "chases", DESIGN.md operational tokens, DuitNow-at-counter tender; product-list export counted in the burden account.
Risks: live-shop review screenshots masked or kept out of the repository (`pic/reviews/*live*` ignored); PGlite out-of-memory drop-and-retry; Pro single-seat deploys checked in M2; backups' 14 extra days stated in the privacy notice.

**Stopped after 5 rounds** (CLAUDE.md: 5 full rounds and a total above 75). Round 5 scored 79; v7.5 applies every round-5 fix but has not been reviewed. The reviewer's estimate for these fixes: Working product about 33 and Real-world usefulness about 25, which would pass; that is unverified until a round 6.
