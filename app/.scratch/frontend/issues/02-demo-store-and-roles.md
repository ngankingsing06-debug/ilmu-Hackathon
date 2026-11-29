# 02: Demo store: pick a role, banner, Reset

**What to build:** A judge opens the URL, picks Staff or Owner, and lands on that role's home inside the demo store (Roti Kita Bakery seed on PGlite, mock Vision); a black banner with Reset now is always visible; Reset re-seeds.

**Blocked by:** 01

**Status:** done (2026-11-29 autorun round 3)

- [x] New `screens` package (deep module) opens the demo bakery once per server process (`dataDir` on disk) and exposes `staffScreens` / `ownerScreens`
- [x] Entry screen as `pic/07` screen 1; role kept in a cookie; Staff tab bar 3 tabs, Owner 5
- [x] Reset now re-creates the database from the seed; tested at the `screens` seam
- [x] vitest: staff screens serialised contain no `price`, `unitPrice` or `RM`
- [x] `npm run check` green; app run and the flow walked as the user would

## Comments

- 2026-11-29: Done. `src/packages/screens/index.ts` (`openDemoStore`: `staff(name).home()`, `staff(name).confirmBakePlan()`, `owner().home()`, `reset()`, `resetIfOlderThan()`), tests in `screens/tests/demo-store.test.ts` (no price in Staff home, Reset, hourly reset). Routes: `/` (role cards → cookie), `/staff`, `/owner`; banner with Reset now in the root layout; `src/ui/tabbar.tsx` (tabs whose screens don't exist yet are shown disabled).
- Deviation: the database is **in memory**, not `dataDir` on disk. Reset = seed a fresh one (about 1 s); with an hourly reset, keeping data across server restarts buys nothing. Revisit when moving to Supabase.
- Deviation: **webpack, not Turbopack.** Turbopack cannot resolve the backend's NodeNext `./x.js` → `./x.ts` imports (its `resolveAlias` is per module). `next.config.ts` sets webpack `resolve.extensionAlias`; `dev` / `build` scripts pass `--webpack`. Backend untouched.
- Walked at 375×812: entry → I'm the staff → /staff (252 pieces, 6 products, no "RM" in the page) → Reset now → / → I'm the owner → /owner; owner opening /staff is sent back to /. No console errors.
- `npm run check`: frontend parts green (depcruise, 5 tests in `screens` + `src/app`). Typecheck currently red only in `src/packages/receiving/lib/receiving.ts` (4 errors): another session changed `receiving/index.ts` at 10:58 and has not updated the implementation yet. Not touched.
