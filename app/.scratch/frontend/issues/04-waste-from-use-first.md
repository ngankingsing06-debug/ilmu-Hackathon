# 04: Throw away from the use-first list

**What to build:** Staff tap Throw away on a use-first row, pick quantity and reason, and the Waste is recorded through `stock.waste` with a 6 s Undo.

**Blocked by:** 03

**Status:** done (2026-11-29 autorun round 3)

- [x] Reason required (Expired, Spoiled in shop, Dropped, Other)
- [x] Waste appears in the Owner's waste report
- [x] vitest at `screens` seam
- [x] `npm run check` green; app run and the flow walked as the user would

## Comments

- 2026-11-29: Done. `screens`: `staff.throwAway({ ingredient, quantity, reason })` (reason from `WASTE_REASONS`; the database refuses more than on hand), `owner.wasteToday()`; tests in `screens/tests/waste.test.ts` (Waste recorded and in the Owner's report with its reason; no reason → refused; more than left → refused). UI: `src/ui/throw-away.tsx` on each use-first row: quantity stepper, reason chips (required), 6 s Undo.
- The Owner's waste report on screen comes with ticket 08.
- Walk (`scratchpad/walk04.py`): Cream 3 → throw away 2, Spoiled in shop → Undo → again → "Cream · 1 left"; no console errors.
- 2026-11-29 (front-end review r5, handoff 3, nit 1): one use-first row per lot (ingredient + expiry date, from `expiringSoon`); Throw away sends that row's `expiryDate` (the screens check it is on the Staff's own use-first list). The button and group are named with the lot ("Throw away Cream, expires 3 Dec"). Once saved, the row says "Thrown away · <reason>" until it is opened again. **Backend gaps:** (1) `record_waste` accepts a lot date only for `received` movements, so the opening-stock lot (kind `adjustment`, which `expiringSoon` lists) is refused by date; screens then record it without the date (`/came in/` refusal only). (2) `expiringSoon` keeps a lot with a crumb left (e.g. 0.02 l after throwing away 2 l with the 0.5 stepper); the old screens filter (< 0.1) needed the quantity Staff may not read, so the row stays until the backend drops crumbs.
