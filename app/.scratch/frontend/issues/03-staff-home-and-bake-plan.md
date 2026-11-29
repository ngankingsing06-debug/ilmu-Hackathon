# 03: Staff home and today's Bake Plan with reasons and Undo

**What to build:** Staff see today's Bake Plan total, Deliveries and use-first list; open the Bake Plan, change only what differed (reason required), tap Done, and can Undo for 6 s; production is confirmed through `bakePlan(STAFF).confirm`.

**Blocked by:** 02

**Status:** done (2026-11-29 autorun round 3)

- [x] Home as `pic/01` screen 2 (data from backend), Switch person chip
- [x] Bake Plan as `pic/01` screen 3: stepper keys ≥ 48 px, reason chips required for each change, Done disabled until reasons chosen
- [x] Undo bar 6 s; confirm happens after the window
- [x] Extra batch button present but labelled not saved yet (backend table missing, handoff)
- [x] Playwright path 1 with screenshots
- [x] `npm run check` green; app run and the flow walked as the user would

## Comments

- 2026-11-29: Done. `screens`: `staff.home()` (bake plan total, use-first), `staff.bakePlan()`, `staff.confirmBakePlan(changes)` (reason required from `BAKE_CHANGE_REASONS`), tests in `screens/tests/bake-plan.test.ts`. UI: `/staff` (Switch → `/staff/switch`), `/staff/bake-plan` (`src/ui/bake-plan-form.tsx`, `stepper.tsx`, `undo-bar.tsx`): Done disabled until each change has a reason; 6 s Undo, confirm runs after the window.
- **Not saved yet (backend gaps, in the handoff):** the change *reason* (`confirm_bake_day` takes numbers only; the reason is validated and dropped); Extra batch (button shown disabled with "not saved yet" after Done); Deliveries today on the home screen (Staff cannot read `purchase_orders`; comes with ticket 05).
- Use-first is read as the Owner inside `screens` (Staff cannot read `stock_movements`), narrowed to name / quantity left / expiry. Backend gap: a staff-safe `use_first()`.
- Walk (Python playwright, 375×812, `scratchpad/walk03.py`): Switch → Hafiz; −1 Kaya roll → Done disabled + "Pick a reason for Kaya roll"; reason → Done → Undo → Done → after 6 s "Done for today · 251 pieces baked"; no "RM" on Staff pages; no console errors. The spec's `@playwright/test` suite is not installed yet; these walks are the verification for now.
- 2026-11-29 (front-end review r5, handoff 1, 2, 9): the reason is now passed on: `confirmBakePlan` sends `bakePlan(actor).confirm(date, { at, changes, reasons })`, so it is kept in `bake_plans.change_reason` and Owner Today shows it ("Staff changes"). Use-first reads `stock(actor).expiringSoon` (Staff Actor, no quantity); the Owner read is gone. After confirming, "Running short" is the `shortOf` that `confirm` answered, kept in `StaffMemory` (screens/lib/staff.ts). **Backend gap:** Staff have no way to read a confirmed day's `shortOf` again, so it lives in screens memory (the sandbox log replays the confirm). `tests/review-r5.test.ts` fails if `lib/staff.ts` or `lib/receiving.ts` uses `OWNER`.
