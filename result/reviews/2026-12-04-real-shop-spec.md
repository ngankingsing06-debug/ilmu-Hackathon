# Review: `result/stockvia-real-shop-spec.md`

Champion standard (CLAUDE.md). Each round is done by a fresh, read-only review subagent. The spec has no screens, so there are no screenshots to copy to `pic/reviews/`.

## Round 1 (2026-12-04): 65/100, not passed

| Criterion | Max | If the spec is carried out in time | Pass line | Current code supports |
|---|---|---|---|---|
| Working product | 40 | 27 | 32 | ~22 (demo only, no live URL, ILMU never called) |
| Real-world usefulness | 30 | 18 | 24 | ~8 (no real shop data) |
| Creativity | 20 | 14 | 16 | ~12 |
| Demo | 10 | 6 | 8 | ~5 |
| **Total** | 100 | **65** | all four | ~47 |

**Reasons per criterion:**
- **Working (27)**: right direction. But steps 1–6 add up to 31–45 h against about 24–30 h left, with no cut line and no fallback. Hosting is undecided. 8 Postgres parity tests are always skipped. `npm run check` is red.
- **Real-world (18)**: hand-over is the evening of Sat 5 Dec and 6 Dec is a Sunday, so there may be no real purchase in the window. There is no plan for proof of use, no opening stock or history import, and no burden accounting.
- **Creativity (14)**: the shift report, held-back log and price memory are good but follow the Shopbell pattern. The autonomy ladder stays at draft_only in the real shop this week, so judges cannot see it.
- **Demo (6)**: no 2-minute video script and no screenshot story.

**Spec claims checked in code**: correct about the pinned date (`screens/index.ts:264,269`), the in-memory `OwnerMemory` (`screens/lib/owner.ts:34-73`), the 270 MB sandboxes (`demo-store.ts:11-20`), the one-item quote reader (`quote-reader/index.ts:13-32`), the 12-hour no-reply flag (`negotiations.ts:251`), the 15-minute lock (`auth/index.ts:33`) and on-disk PGlite (`db/lib/open.ts:120-123`). **Wrong**: "connects with a role that cannot bypass RLS". It connects as `postgres` (the table owner) and runs `set local role` per transaction (`db/lib/postgres.ts:1-8`, ADR-0006 addendum).

**Current state**: `npm run check` fails at typecheck: `screens/tests/purchasing-screens.test.ts:452,453,476` (`orderAtFallback`, `anyway` missing), apparently another session's unfinished work. `npm run simulate` passes.

**Gaps a champion entry would not have, by impact:**
1. [important] The schedule does not fit and has no fallback. Define the minimum slice for 5 Dec and a cut-off time; consider on-disk PGlite on an always-on Singapore server instead of Supabase; make the check green first.
2. [important] No plan for proof of real use. Backfill from WhatsApp "Export chat" (top 3 Suppliers) and 8–12 weeks of POS history; a "replay last week" shift report; a recorded real session on 7 Dec with consent; a signed-statement template; a list of metrics to capture.
3. [important] No burden accounting for the Owner and Staff (daily CSV, forwarding each reply, setup sheet, limits, opening count, double entry if the POS keeps stock). Add a minutes-now vs minutes-with-Stockvia table with a hard cap; Owner only this week; the top 20–30 SKUs; default limits = last price +10%, confirmed once; import the POS stock snapshot.
4. [important] The data model does not fit baking supplies: `products.stock_item_id` is unique (`0016:3`), and there is no pack conversion (25 kg bag sold per kg; 50 boxes a case). Add `supplier_items` (Supplier, item, units per pack, Supplier's name or code) with conversion checks in code.
5. [important] The ±30% rule cannot fire in week 1 (no history). Baseline from setup, backfill or recent invoices; otherwise each Supplier's first reading goes to the Owner.
6. [important] Opening stock and history import are in no step. Put them in step 3.
7. [important] Deployment details: the server and database in the same region (per-row queries such as `negotiations.ts:257`); Supabase direct connection is IPv6-only, so use the pooler, and migrations' advisory lock needs session mode [unverified]; Vercel Hobby forbids commercial use [unverified]; demo and shop in one Node process means a demo memory blow-up takes the shop down: split the processes.
8. [important] Security: the demo role cookie (`signed.ts`) and merchant sessions (`auth/index.ts:57`) share one `SESSION_SECRET` and the same HMAC. Use two keys or a purpose prefix, plus a test.
9. [important] ADR conflicts not recorded: an always-on server overrides ADR-0004; real-shop draft_only plus the ladder amends ADR-0007; the ADR-0006 description is wrong. Add ADR-0009/0010 and fix the security line.
10. [important] No operations alerting. Add an external uptime monitor, a daily-job heartbeat, and error alerts to a team phone.
11. [nit] No 2-minute video script.
12. [nit] Stories 31 (invoice photo) and 12 (price-list image) are not scheduled. Long screenshots are scaled to 1280 px (`sample-photo.tsx:17`), so tile them first. Screenshot "evidence" is the model's own transcript: show the image crop next to the value.
13. [nit] Session length not stated (demo 12 h, `session.ts:12`). The public Owner phone number lets anyone lock them out for 15 minutes, again and again. Use a 30-day device session and per-IP rate limits.
14. [nit] Backups on the same server; the tablet conflicts with ADR-0001; no iPhone path for quotes; vague injection-test expectation; no retention for `reply_text`; whether a DuitNow ID is a financial account (16.2) is a grey area.

**Track-card hard requirements**: live URL to 14 Dec blocked on hosting; real-use proof and consent only listed as questions; no 2-minute video plan; no keys in the repo (planned scan): ok; no sensitive personal data: mostly ok; English: ok.

**Fixes made after round 1**: the spec is rewritten as v2. ADR-0009 (always-on server, two processes) and ADR-0010 (draft only plus the autonomy ladder) are added.

## Round 2 (2026-12-04): 76/100, not passed

| Criterion | Max | If carried out in time | Pass line | Current code |
|---|---|---|---|---|
| Working product | 40 | 31 | 32 | ~22 |
| Real-world usefulness | 30 | 23 | 24 | ~6 |
| Creativity | 20 | 15 | 16 | ~12 |
| Demo | 10 | 7 | 8 | ~5 |
| **Total** | 100 | **76** | all four | ~45 |

**Round 1 issues**:
- resolved: 2 (proof of use), 4, 5, 6, 10 and 11;
- partly resolved:
  - 1: M1 is underestimated, and M0 is out of date;
  - 3: no receiving row, and Android share is counted as existing;
  - 7: hosting undecided, and no DNS or hardening;
  - 12: deferred, which is accepted;
- resolved, with a remainder:
  - 8: it opened gap 1 below;
  - 9: ADR-0008 and Q30 are not marked as superseded;
  - 13: X-Forwarded-For trust;
  - 14: the iPhone copy claim is unverified.

**New gaps, by impact:**
1. [important] Shop-process privilege hole: `chooseRole` signs an owner role cookie for any visitor (`app/actions.ts:12-24`), and `requireRole` trusts only that cookie (`session.ts:28-35`). Running the same code as the shop process with a new key lets anyone become the Owner. `importSamplePos` (`owner/actions.ts:44`) would write sample sales into real data, and `resetDemo` is dangerous too. Fix: those actions throw in shop mode, and `requireRole` uses `auth.currentActor`. Add tests.
2. [important] No receiving path in the real shop: stock only goes down. Fix: an Owner tap on the order, "arrived as ordered / differences", or a weekly POS stock snapshot, and add it to the burden account.
3. [important] Inputs have no deadline: a real POS export sample, one Supplier chat export, the phone type, the ILMU key and the host. Add M-1, due Fri 12:00, plus a fallback for POS exports without receipt lines.
4. [important] Association mining is not in the minimum slice and is statistically weak:
   - Top-5 by lift favours chance pairs of rare items. Rank by a lower confidence bound or a Fisher/hypergeometric p-value with a multiple-comparison correction.
   - The stability check needs at least 3 co-occurrences in the recent 4 weeks.
   - 8–12 weeks of history contain no festival season, so season windows need 14 months.
   - Wholesale receipts dominate co-occurrence: cap lines per receipt or treat B2B separately.
   - Shelf cards should use the A→B confidence.
   - Move the thresholds into M5 (about 2 h).
5. [important] The "helps while resting" output never reaches the Owner: the daily job only reminds, inside the app. Fix: at night, forecast days of cover and pre-draft quote requests (drafts are not decisions), then send a one-line morning push (Web Push, or the Meta test number with the Owner as a verified recipient [template rules unverified]).
6. [important] The POS computer would hold a 30-day Owner session that Staff can use to see costs. Fix: an upload-only device link that only accepts the CSV and only shows "received N lines".
7. [important] Operations security: copying a live PGlite data directory can corrupt the backup. Use `dumpDataDir()` [unverified] or a short stop, and verify the restore by counting rows. Server hardening: SSH keys only, firewall 80/443, automatic security updates, a non-root user, trust X-Forwarded-For only from the proxy.
8. [nit] M0 is out of date: typecheck now passes; 3 translation tests fail at `ui/locale.test.ts:60`.
9. [nit] iPhone "copy the whole conversation" is not a documented WhatsApp feature. Use Export chat (a zip) and unzip on the server.
10. [nit] The "retry with an operation ID" claim has no slot in the schedule.
11. [nit] Others:
    - a domain and DNS;
    - tiered prices and prices with or without SST held as unmatched;
    - a team password-reset path;
    - do not `next build` on a 4 GB server;
    - define "saved RM" against the last actual order;
    - backup shots for video beats 4 and 5;
    - a third-party credits list (Terms 9.4).

**Code claims checked**: correct about the pinned date, the `OwnerMemory` fields, blocked merchant sign-in, `bundles.ts:4` thresholds, receipt dedupe, the account-only lock and the single key. **Wrong**: the "store-factory seam" does not exist. There are only `openDemoStore` (`screens/index.ts:257`) and `demoStore()` (`demo-store.ts:46`), and the Owner context needs demo fixtures (`owner.ts:105-122`). M1 is estimated at 12–16 h.

**Commands**: `npm run check` exits 1: typecheck and depcruise pass; tests 604 pass, 3 fail (locale), 8 skipped. `npm run simulate` passes.

**Fixes made after round 2**: spec v3. The fixes were:
- a new `openShopStore` seam, and the actor resolved from the merchant session;
- demo-only actions blocked in shop mode;
- the 02:00 night run and the 07:30 Web Push;
- "Arrived as ordered" booking-in;
- the upload-only POS link;
- the statistics: wholesale receipts apart, Wilson ranking, Fisher with Benjamini–Hochberg, the stability check and 14 months of history for seasons;
- backup with a restore check, and server hardening;
- M-1 inputs due Fri 12:00, and a 4-person plan of 41–51 h;
- the video's backup shots, credits, and the ADR-0008 and ADR-0009 notes.

## Round 3 (2026-12-04): 78/100, not passed

| Criterion | Max | If carried out in time | Pass line | Current code |
|---|---|---|---|---|
| Working product | 40 | 31 | 32 | ~23 |
| Real-world usefulness | 30 | 23 | 24 | ~6 |
| Creativity | 20 | 16 | 16 | ~12 |
| Demo | 10 | 8 | 8 | ~5 |
| **Total** | 100 | **78** | all four | ~46 |

**Current code**: `npm run check` is green (609 tests pass, 8 skipped). `npm run simulate` passes.

**Round 2 issues**:
- resolved: 1, 3, 5, 6, 7, 9, 10 and 11;
- partly resolved: 2 (it opened new gap 1);
- resolved in the spec: 4 (it opened new gap 2);
- still open:
  - 8: M0 is out of date;
  - round 1's #9 remainder: Q30, ADR-0004 and ADR-0007 do not point to ADR-0009 and ADR-0010.
- Also noted:
  - `dumpDataDir` exists in PGlite 0.6.1's types (`interface-CE0YfSSO.d.ts:883`);
  - `api/owner/alerts/route.ts:6` uses `currentRole()` and `demoStore()`, and 23 files call `demoStore()`.

**New gaps, by impact:**
1. [important] One-tap "Arrived as ordered" is rejected by the database: `0016_retail_stock.sql:29-41` requires an expiry date for every mapped retail receipt, including moulds and boxes. Fix: a `needs_expiry` flag on stock items, the trigger only for perishables, one date question for perishables, a test, and +1 h on M6. Verified by the main session.
2. [important] The POS import does not fit a baking-supplies shop:
   - Quantities must be whole numbers (`sales/index.ts:130`; `sales_lines.quantity integer`, `0003:14`), so 0.5 kg lines are skipped and their receipts held. Verified by the main session.
   - Lines for items outside the catalog are dropped (`:369-376`), so with only 20–30 items, basket mining sees few items and the receipt count is too small.
   - Fix:
     - make the quantity `numeric(12,3)` and parse decimals;
     - import every POS product at setup, without stock links;
     - count lines per receipt at parse time;
     - report decimal quantities in the setup check;
     - add 2–3 h to M3.
3. [important] Supplier confidentiality: the video, screenshots and README would show real Supplier names, numbers and prices, but the consent covers only the Owner. Fix: rename Suppliers and mask numbers and prices in public material, or the Owner gets the Supplier's consent. Put it in the proof section and the consent form.
4. [nit] Statistics:
   - Wilson ranking of A→B favours a B that everyone buys. Rank by (lower bound − P(B)), or word shelf cards as "6 in 10, against 2 in 10 overall".
   - Pre-filtering pairs at ≥ 5 co-occurrences before BH biases the false discovery rate. Filter by each item's own frequency instead.
   - Who tags size and category is not stated.
5. [nit] Web Push gaps: no service worker yet; a VAPID private key is missing from the secrets list; the push library must be read before use; the scheduler mechanism (`instrumentation.ts` timer or a systemd timer calling an authenticated endpoint) is not stated.
6. [nit] Upload link: size and rate limits; a token in the URL ends up in proxy logs.
7. [nit] Submission day has no schedule: video edit, README, making the repository public, the form.
8. [nit] Wording: "the daily job only reminds" contradicts the 02:00 pre-drafting; the two hold lists differ.

[unverified]: whether `next start` in Next 16 is a single process (one process must own the PGlite data directory).

**Fixes made after round 3**: spec v4. The fixes were:
- `needs_expiry` with a pre-filled date for perishables;
- decimal sales quantities, and every POS product imported;
- Supplier confidentiality: renamed and masked in public, with the consent wording;
- the statistics: Wilson lower bound minus P(B), an item-frequency filter, and attributes taken from names;
- the systemd timer, the service worker, VAPID and a read-first push sender;
- the upload token after `#`, with size and rate limits;
- the submission-day timeline;
- the unified hold list;
- the "what the agent does alone" list;
- the ADR-0004/0007 and Q30 pointers.

## Round 4 (2026-12-04): 79/100, not passed

| Criterion | Max | If carried out in time | Pass line | Current code |
|---|---|---|---|---|
| Working product | 40 | 31 | 32 | ~23 |
| Real-world usefulness | 30 | 23 | 24 | ~6 |
| Creativity | 20 | 17 | 16 | ~12 |
| Demo | 10 | 8 | 8 | ~5 |
| **Total** | 100 | **79** | all four | ~46 |

**Current code**: `npm run check` passes (609 tests pass, 8 skipped), and `npm run simulate` passes.

**Round 3 issues**: all resolved in the spec (1–8 and the ADR pointers). `next start` running as a single process stays [unverified] and is to be checked in M2, which is accepted.

**New gaps, by impact:**
1. [important] Stock is stale between uploads, so the night forecast and the 07:30 push are wrong. `day/lib/planning.ts:105-143` starts demand at `date` and takes stock from the ledger. Days without imported sales are only removed from the history, and what sold on them is never deducted (verified by the main session). With 1–2 uploads a week, up to 6 days of sales are missing and "runs out by Thursday" under-reports. Fix:
   - project stock from the last imported sale time to now;
   - say "based on sales to Tue" in the push;
   - add a test with an injected clock;
   - ask whether the POS can email a daily report.
2. [important] The critical path sits on one person with no interface freeze. M3, M5 and M7 need M1's `openShopStore` and `agent_events`, and M1 (12–16 h) is all on A. The host decision blocks M2. Fix:
   - A freezes the `openShopStore` signature and an in-memory implementation by Fri 15:00;
   - split M1 into M1a (the seam) and M1b (sign-in, lock, keys);
   - make the host an M-1 input due Fri 12:00.
3. [nit] An account-and-IP lock does not stop guessing spread across IPs. Exempt signed-in device cookies, and add a per-account daily cap that needs a team reset.
4. [nit] Statistics:
   - seasonal confounding (Mid-Autumn, Deepavali, Christmas): stratify by week (CMH);
   - the test for sets of 3 is not stated;
   - exclude the shop's own bundled or promoted items.
5. [nit] Different bundle layers in one Next process may open two PGlite instances. Keep it on `globalThis` as `demo-store.ts:20` does, add a lock file, and force dynamic rendering.
6. [nit] Top 10 entries must keep the URL up until the January 2027 finals, so budget the host to January.
7. [nit] WhatsApp export may be a `.txt` (Android) or a zip, with locale-dependent dates [unverified]. Accept both.
8. [nit] "Minutes with Stockvia" has no measurement. Use foreground page time, logged in `agent_events`.
9. [nit] The backup key sits with the backup. Use public-key encryption (age) with only the public key on the server, and keep the raw CSVs for 14 days.
10. [nit] On iPhone, the home-screen PWA does not share cookies with Safari, so sign in inside the PWA on setup day.

**Fixes made after round 4**: spec v5. The fixes were:
- the projected stock in the night run ("based on sales to Tue"), with a test;
- an interface freeze at Fri 15:00, and M1 split into M1a and M1b;
- the host made an M-1 input, budgeted to January 2027;
- the device-cookie exemption from lockout, and a daily per-account cap;
- the statistics: CMH by week, a test for sets of 3, and the shop's own bundles excluded;
- PGlite on `globalThis` with a lock file;
- age encryption for backups, and raw CSVs kept 14 days;
- foreground minutes measured;
- sign-in inside the iPhone PWA;
- both chat export formats accepted.

## Round 5 (2026-12-04): 79/100, not passed

| Criterion | Max | If carried out in time | Pass line | Current code |
|---|---|---|---|---|
| Working product | 40 | 31 (about 32–33 with gaps 1–2 fixed) | 32 | ~23 |
| Real-world usefulness | 30 | 23 (about 24 with gaps 1–2 fixed) | 24 | ~6 |
| Creativity | 20 | 17 | 16 | ~12 |
| Demo | 10 | 8 | 8 | ~5 |
| **Total** | 100 | **79** | all four | ~46 |

**Round 4 issues**: resolved: 1–3, 5–7, 9 and 10; partly resolved: 4 (the test for sets of 3 was wrong) and 8 (foreground time only).

**New gaps:**
1. [important] The Owner's Buy list covers one day only, and it disagrees with the push. In retail mode `owner.ts:273` calls `forecastDay(tomorrow)` and `owner.ts:359` calls `suggest({from: tomorrow, to: tomorrow})`. The lead-time-aware `planning.reorder` (`planning.ts:105`, `REVIEW_DAYS = 1` at `:45`) is called only by a test (`day/tests/retail.test.ts:82`). Verified by the main session. Fix:
   - in shop mode, the Buy list uses `reorder()` on the projected stock;
   - each Supplier gets an order cycle (default 7 days);
   - a test: a cycle of 7 plus a lead time of 3 covers 10 days, and the push equals the page.
2. [important] Importing every POS product without a stock link breaks the Buy list. `forecastDay` takes every product (`planning.ts:83`), and `suggest` throws "needs a stock item" for any unlinked one (`orders.ts:225-228`). Verified by the main session. Fix: retail demand only for linked products, plus a test with 500 unlinked products.
3. [nit] Statistics:
   - the test for sets of 3 must be two BH-corrected tests, B–C among receipts with A and A–C among receipts with B;
   - sets of 4 have no test;
   - CMH needs an exact version for sparse counts;
   - shelf cards should say "receipts", not "customers";
   - a trade flag should take priority over the 15-line rule.
4. [nit] The burden minutes miss the WhatsApp and POS steps. Time the upload page, and add stated fixed estimates for the outside steps.
5. [nit] For "4 of 5 readings confirmed", say that backfilled readings count only if the Owner confirmed each one.
6. [nit] "Bound to localhost" means nothing behind a local proxy. Deny the internal path at the proxy, or use a separate port.
7. [nit] Data:
   - photos are not backed up;
   - raw CSVs may contain customer data, so strip unmapped columns before keeping them;
   - retention cleanup is after 8 Dec.
8. [nit] The stop switch has no code and no slot. Add it to the demo (about 1 h), or do not claim it.
9. [nit] Spec facts: `ingredients.pack_size` already exists with whole-pack rounding (`purchasing/index.ts:112-113`); the ILMU timeout is 15 s (`quote-reader/ilmu.ts:26`), not 20 s.

**Outside the spec's reach**:
- whether the Owner really buys between 5 and 8 Dec, and whether the shop opens on Sunday 6 Dec;
- whether the user pays for a host and decides by Fri 12:00;
- whether four people start on Friday morning, and with what skills;
- the POS export format and whether it can email reports;
- when the ILMU key arrives;
- Android battery savers delaying pushes [unverified].

**Fixes made after round 5**: spec v6, not reviewed.
- Important gaps fixed:
  - the Buy list uses the lead-time reorder with per-Supplier order cycles (default 7 days), the same result as the push;
  - reorder demand comes from linked products only, tested with 500 unlinked products.
- Nits fixed:
  - the test for sets of 3 is two tests, and sets of 4 are not shown;
  - exact CMH for sparse counts;
  - "receipts" wording on shelf cards;
  - the trade flag before the 15-line rule;
  - outside steps timed once and labelled estimated;
  - backfilled readings count only if confirmed;
  - a separate port for the job endpoint;
  - photos backed up, raw CSVs stripped to mapped columns, and retention cleanup after 8 Dec;
  - the stop switch in M7;
  - the `pack_size` and 15 s facts corrected.
- The total is now 48–61 h.

**Stopped after 5 rounds** (CLAUDE.md: 5 rounds and a total above 75). What is still missing is in the main session's message to the user of 2026-12-04.
