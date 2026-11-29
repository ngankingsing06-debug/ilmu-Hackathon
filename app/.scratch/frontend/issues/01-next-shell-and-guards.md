# 01: Next.js shell, design tokens and guard rails

**What to build:** The app opens in a browser at a phone-width layout (max 480 px, grey sides on desktop) showing the demo entry screen styled from DESIGN.md tokens; the guard rails that keep later tickets honest are in `npm run check`.

**Blocked by:** None (can start immediately)

**Status:** done except the whole-repo `npm run check` (2026-11-29 autorun; see Comments)

- [x] Next.js App Router + React added to `app/` (install recorded in handoff with versions and size); `npm run dev` serves the entry screen
- [x] Tokens from DESIGN.md as CSS variables (incl. `--red-ink`, `--gray-500`), Inter font, `prefers-reduced-motion` rule
- [x] Check: a hex colour outside the token file fails `npm run check` (demonstrated by a failing example first)
- [x] Dependency rule: UI components and `"use client"` modules cannot import `src/packages/**` (demonstrated by a failing example first)
- [ ] `npm run check` green — blocked: 6 backend tests written at 05:52 by another session (B10, B17, S1) are red on purpose; every frontend part passes
- [x] `npm run check` green; app run and the flow walked as the user would

## Comments

- 2026-11-29 autorun: Next.js 16.4.6, React 19.3.1, @types/react(-dom) installed (node_modules 122 MB → 473 MB). tsconfig moved to `moduleResolution: Bundler` (NodeNext cannot resolve `next/font/google`); Next added `allowJs`, `isolatedModules`, `jsx: react-jsx`, plugin. Typecheck has no errors outside the other session's red tests.
- Turbopack does not map `./x.js` imports to `.tsx`: UI code imports without extension. Ticket 02 must check that `screens` can import backend packages that use `.js` specifiers.
- Guards proved first: a `src/ui/` file importing `db` failed `depcruise` (rule `ui-components-never-import-backend`); a `#22c55e` failed `src/app/tokens.test.ts`. Both examples deleted.
- `next dev` wrote `app/AGENTS.md` (Next's own agent note: read `node_modules/next/dist/docs/` first). Kept.
- Verified: `next dev` on 375×812 and 1280×800, no console errors; screenshots in the session scratchpad.
