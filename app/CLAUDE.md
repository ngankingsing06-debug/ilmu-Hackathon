# RotiPilot app

Backend for the bakery system described in `../result/企划书.md`. Frontend is designed in another session; do not build UI here until it is handed over.

- Packages are deep modules: see [src/packages/README.md](./src/packages/README.md) before adding or importing one.
- `npm run check` = typecheck + boundary lint + tests. It must pass before you say a ticket is done.
- Run tests with `npm test`, never bare `npx vitest`: `scripts/vitest.mjs` fixes the Windows lower-case drive letter that breaks Vitest.
- TypeScript stays on 5.x: dependency-cruiser cannot read TypeScript 7.
- Database work: read `../skills/backend/README.md` first (Supabase Postgres rules). Local dev uses PGlite with the same SQL migrations as Supabase.
- Do not commit. The user decides when commits start (hackathon Terms 8.3: substantial code must be written 1–8 Dec).

## Agent skills

### Issue tracker

Local markdown under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels as the `Status:` line of each ticket. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context, kept in `../result/` (GLOSSARY.md, docs/adr/). See `docs/agents/domain.md`.
