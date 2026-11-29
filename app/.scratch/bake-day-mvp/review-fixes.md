Status: 2026-11-30 (after a reboot). Rounds 1–7 DONE and fixed (scores 37, 38, 38, 48, 53, 55, 56). Scoring reviews are PAUSED (grilling-log Q33) until live URL / real store / frontend wiring are in place. `npm run check` green: 455 passed + 8 Postgres skipped (8/8 with TEST_POSTGRES_URL; container `rotipilot-pg`, start Docker Desktop then `docker start rotipilot-pg`).
User decision 2026-11-29 (grilling-log Q33): after round 7 is reviewed and fixed, PAUSE scoring reviews until live URL / real store / frontend wiring are in place. Do not start round 8 on your own.
CLAUDE.md: keep fixing and re-reviewing until 5 rounds AND total > 75; each round copies 5–8 screenshots to `pic/reviews/<date>-<name>-r<N>/`. NEXT: round 4 → `result/reviews/2026-11-29-backend-r4.md`.
CLAUDE.md now says: keep fixing and re-reviewing until 5 rounds AND total > 75 (memory keep-fixing-after-failed-review). NEXT: round 4 review → `result/reviews/2026-11-29-backend-r4.md`, fix. Then Supabase adapter (Q30). Frontend note: `.scratch/frontend/backend-handoff-2026-11-29.md`.

## Round 3 (done, last)
- Review: `../../../result/reviews/2026-11-29-backend-r3.md`. Score 38/100 (Working 19/40, Real-world 3/30, Creativity 14/20,
  Demo 2/10), with important findings I1–I10 and nits N1–N12.
- Fixed fail-to-pass: I1, I2, I3 (changed approach: complete receipts on re-import instead of skipping them whole, because
  of drinks), I4, I6, I7 (README only), N1, N3, N6. New migration 0008; tests in `day/tests/review-round3.test.ts` (10).
- `npm run check` green across everything: 304/304 tests (the frontend session's files pass now). simulate exits 0.
  7 mutation checks were caught.
- Open: I5 (frontend file + R7 decision), I8, I10 (P0 features), I9 (needs the real store's POS export), nits.

## Round 2 (done)
- Review: `../../../result/reviews/2026-11-29-backend-r2.md`. Score 38/100 (Working 18/40, Real-world 4/30,
  Creativity 14/20, Demo 2/10), with 11 important findings (R1–R11) and nits N1–N12.
- Fixed fail-to-pass: R1, R2, R3, R4, R5, R6, R11, N1, N5, N7.
  - New migration 0007. New tests in `day/tests/review-round2.test.ts` (15) and `vision/tests/ilmu.test.ts` (+2).
  - Backend: 264/264 tests. `npm run simulate` exits 0. 5 mutation checks were caught.
- `npm run check` is NOT fully green, and the cause is not ours: the frontend session's new `src/packages/screens/tests`
  (4 tests failing) and `src/app/staff/bake-plan/page.tsx` (1 type error) were created 11:01–11:03 and are still in
  progress. Do not touch them. Run backend tests with `npm test -- --exclude "src/packages/screens/**"`.
- Open: R7 (Staff use-first: needs the Owner's decision), R8 (Supabase adapter, HTTP, login), R9 (real store has no
  production history: needs the user's decision), R10 (P0 endpoints), and nits N2–N4, N6, N8–N12.
- 2026-11-29 user decision (grilling-log Q26): Terms 8.2/8.3 disqualification risk is accepted by the user. Do NOT list
  them as decisions for the user or as blockers in the round 3 report; a real bakery wanting the product comes first.
- Round 3: a fresh reviewer, same brief as round 2. Save its report to `result/reviews/2026-11-29-backend-r3.md`. Then fix
  and report the final state to the user honestly: the 80% bar cannot be reached without a UI, a live URL and a real user.

## Step 10 progress (scoring review, max 3 rounds)
- Round 1: the review is in `../../../result/reviews/2026-11-29-backend.md`. Score 37/100 (Working 17/40, Real-world 5/30,
  Creativity 13/20, Demo 2/10). Every criterion is below 80%, and 11 important findings were open.
- Fixed in round 1, all fail-to-pass: B1–B14, B16, B17 price writeback, B18. Details are in the review file under the main session's fix log (heading 「主会话修复记录」: the review reports stay in Chinese).
  - Migration 0006 is new.
  - `npm run check` passes: 247/247 tests.
  - `npm run simulate` exits 0.
  - 6 mutation checks were each caught by a test.
- Not fixed yet: B15 (order sent/received states), B19 (productId keys), the B17 setup/catalog module, nits.
- Gaps code cannot close: live URL, real user, ILMU test on real photos, Terms 8.2 and 8.3. These need the user, or 1 Dec.
- Round 2: open a NEW reviewer (fresh context, read-only, same brief as round 1, with no conclusions from us). Save its report
  as `result/reviews/2026-11-29-backend-r2.md` (or the date of the day it runs). Fix, then `npm run check`.
  Follow the Usage rule below.

## Progress (steps 1–9)
- Steps 1–9 done. Evidence: `npm run check` cold ×4 → 214/214 tests, no boundary violations, typecheck clean;
  `npm run simulate` exit 0. The 13 red tests are green, plus a new forecast test (calendar weeks).
- Mutation checks, each caught by a test, files restored: Staff reading the ledger, temp tables allowed, closed Delivery
  editable, `reset role` allowed, no bakery time zone, use taken from a lot that arrived later, old orders counted as on the
  way, expired lot serving later days.
- Docs: spec.md permissions paragraph corrected (connection is the superuser switching role; trust boundary = no user SQL);
  ADR-0006 gained a 2026-11-29 addendum.
- Stopped after step 9 because `usage-latest.json` was missing (00:33 and 00:40): the statusLine does not seem to run in
  the VS Code extension.
- Step 10 must follow the current CLAUDE.md rule "Review: the champion standard": fresh read-only reviewer whose brief starts by reading
  C:\maven\ilmuHack\CLAUDE.md (and app/CLAUDE.md); write its result to `result/reviews/<YYYY-MM-DD>-backend.md`; fix;
  re-review until no important issue and every criterion ≥ 80% of its maximum, at most 3 rounds.

# Fixing the code review of 2026-11-28

## Usage rule (the user's instruction): stop when the 5-hour quota has 40% or less left

- Before starting, and after finishing each Plan step below, read `C:/Users/User/.claude/usage-latest.json`
  (written by the statusLine script `~/.claude/statusline-usage.mjs`). Trust it only if `updated_at` is within the last
  ~3 minutes.
- If `five_hour_remaining_percentage` <= 40: stop. Update this file (which steps are done, what is next), then CronCreate a
  one-shot resume 3 minutes after `resets_at` (convert the epoch seconds to local time) with the same resume prompt, and end
  the turn with a short Chinese note to the user.
- If the file is missing or stale (VS Code may not run statusLine; untested as of 23:39): finish Plan steps 1–9 only, then
  stop the same way and schedule the resume for about 5 hours after this session's work started (e.g. 05:36), leaving
  step 10 (the scoring review) for the next window.
- If a usage limit is hit anyway, Claude Code waits for the reset and continues by itself (`autoContinueAtUsageLimit`,
  default on); keep this file current so the continuation knows where it is.

The independent review found permission holes and stock/time bugs. Fail-to-pass tests are ALREADY WRITTEN and RED
(13 failing, confirmed): `src/packages/day/tests/staff-cannot.test.ts` (findings 1–5) and
`src/packages/day/tests/timing.test.ts` (findings 6–9 + 'refunded'). Do not weaken them; fix the code.

## Plan (in this order)

1. **Migration `db/migrations/0005_hardening.sql`** (append-only; do not edit 0001–0004):
   - `revoke temporary on database <current_database()> from public` (DO block + format).
   - Staff: `revoke select, insert on stock_movements`; `revoke insert on supplier_returns`;
     `revoke update (actual_quantity, confirmed_by, confirmed_at) on bake_plans`; deliveries: revoke update, then
     `grant update (invoice_photo_ref)` only. Revoke execute on `consume_for_production` from both app roles and
     `alter function … set search_path = public, pg_temp`.
   - Security definer functions (all `set search_path = public, pg_temp`, execute granted to both roles):
     `confirm_bake_day(p_date date, p_at timestamptz, p_changes jsonb, p_by text)` (errors: "There is no Bake Plan for",
     "Not in the Bake Plan for", "already confirmed" when re-confirmed with different numbers; same numbers = no-op;
     sets actual = coalesce(change, planned) then performs consume_for_production);
     `close_delivery(p_id bigint)` (errors "already closed", "Still waiting for a person to confirm: <names>";
     inserts received movements for accepted > 0 and draft supplier_returns for rejected > 0 with reason
     coalesce(ai_defects, 'rejected at Inspection') and photo_ref; sets status closed);
     `record_waste(p_ingredient bigint, p_qty numeric, p_at timestamptz, p_reason text)` (errors
     "Waste quantity must be more than 0", "Cannot record % as Waste: only % on hand").
   - Triggers: bake_plans before update/delete → raise "Production on % is already confirmed" when old.confirmed_at
     is not null and actual/planned change (or delete); deliveries before update → raise "This Delivery is already closed"
     when old.status = 'closed'; delivery_lines before insert/update → same when the parent Delivery is closed.
   - supplier_returns status check: add 'refunded' (drop + re-add `supplier_returns_status_check`).
2. **db/lib/open.ts**: in `enter()` add `set local timezone = 'Asia/Kuala_Lumpur'` (move BAKERY_TIME_ZONE into lib, re-export
   from index); Session.query/transaction refuse SQL matching `/\b(reset|set)\s+(local\s+|session\s+)?(role|session\s+authorization)\b|\breset\s+all\b/i`
   with "not allowed". Fix the false spec claim: the app connects as the superuser and switches role per transaction;
   the trust boundary is that users never send SQL (same as Supabase's authenticator). Update spec.md + ADR-0006.
3. **App code**: bakePlan.confirm → `select confirm_bake_day($1,$2,$3::jsonb,$4)`; receiving.close → `select close_delivery($1)`;
   stock.waste → `select record_waste(...)`; remove `Returns.createDraft` (only the DB creates drafts); returns NEXT gets
   'refunded' (from requested/replied); ReturnStatus type adds 'refunded'.
4. **Lots by time (finding 8)**: `stock/lib/lots.ts` → replay movements in time order (inflows before outflows at the same
   instant); an outflow at t draws only from lots that arrived ≤ t, non-expired-at-t first, earliest expiry first.
   Add `Stock.lots()` returning remaining lots for purchasing.
5. **Purchasing (findings 6–7)**: `purchasing/orders.ts` → incoming = confirmed/sent orders with `deliver_on between from and to`;
   usable = per-day allocation: new `purchasing/lib/usable.ts` walks days from..to, each day's need (that day's planned
   production × Recipe) taken from lots with expiry null or ≥ day, earliest expiry first; usable = taken + what is left in
   lots still valid on `to`.
6. **Tests that touched Staff stock**: change `bakery.stock(STAFF).onHand()` to OWNER in receiving.test, returns-waste.test,
   sales-bake-plan.test, full-day.test. full-day "edits a quantity" test: literal total 111 (6 kg butter × 18.50).
7. **Forecast nit (12)**: "last 4 / last 8 same weekdays" = calendar weeks (daysBefore ≤ 28 / ≤ 56), not the last N rows.
   Add a test (missing week 2; early Sell-outs in weeks 1, 3, 5 → only 2 of 3 count → not raised).
8. vitest.config.ts: `testTimeout: 30_000` with a comment (PGlite start-up under parallel load; not hiding a logic flake).
9. Run `npm run check` several times cold; mutation-check one fix per group; mark this file done.
10. (NEXT) The CLAUDE.md rule "Review: the champion standard": spawn a fresh read-only scoring reviewer (brief starts with "read
    C:\maven\ilmuHack\CLAUDE.md fully and follow it"), save its report to result/reviews/, fix, re-review (max 3 rounds),
    report to the user with the score. Check usage-latest.json before and after each round (Usage rule above).

Not fixed on purpose (nits): selling prices visible to Staff (they sell at the POS); confirmLine may raise delivered above
the invoice without a flag; duplicated date helpers across packages.
