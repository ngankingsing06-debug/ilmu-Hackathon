# Supabase integration: Postgres driver and local test database (2026-11-29)

The decision is in `grilling-log.md` Q30 (Supabase + Vercel free tier). On 2026-11-29 the user agreed to installing `pg` and to downloading the official Docker image `postgres:17`.

## Driver: `pg` (node-postgres)
- Version 8.23.1, MIT license, last npm update 2026-09-30, repository github.com/brianc/node-postgres. It depends only on 6 small packages by the same author (pg-pool, pg-protocol, pg-types, etc.). Pure JavaScript, no native compilation needed.
- What I read: the README, and the query queue in `lib/client.js` (`query()`, `_pulseQueryQueue`). It supports Pool and parameterised queries; when there are no parameters, one query can contain several statements (migrations need this).
- Compared with the other candidate, `postgres` (porsager, Unlicense), and chose `pg`: it has the most users, the examples in the Supabase docs use it too, and `@types/pg` provides ready-made types.
- Usage is in `app/src/packages/db/lib/postgres.ts`:
  - Uses a Pool; each transaction runs `set local role` to switch to the Actor's role, and shares the same Session (`sessionOn`) with PGlite.
  - Migrations take an advisory lock, so even if two servers start at the same time, migrations do not run twice.
  - numeric and int8 are converted to JS numbers, and dates stay strings, consistent with PGlite.

## Two things Supabase needs special handling for (migration 0010)
1. **The connecting user is not a superuser**: Supabase's `postgres` user is not a superuser. It must first become a member of `rotipilot_owner` and `rotipilot_staff` before it can `set role`. It created these two roles itself in 0001, so it can grant them to itself.
2. **Data API**: anyone who has the public anon key can access the database as `anon`, and Supabase by default grants anything newly created in the public schema to `anon` and `authenticated`. Our app does not use the Data API, so we revoke all of these grants, including for objects created in the future; we also revoke PUBLIC's execute permission on all functions.
   - Guardrails: `db/tests/grants.test.ts` runs every time and checks that no definer function or table is open to PUBLIC. `day/tests/postgres.test.ts` checks, one by one on Postgres, which tables and functions `anon` and `authenticated` can use; the result must be empty.
   - The point "Supabase grants to the API roles by default" comes from my knowledge of Supabase and **has not been verified on a real Supabase project**. After registering an account, run `postgres.test.ts` again, pointed at Supabase.

## Local test database (Docker)
```
docker run -d --name rotipilot-pg -e POSTGRES_PASSWORD=localtest -p 127.0.0.1:54329:5432 postgres:17
# Simulate Supabase: one non-superuser, plus Supabase's API roles
docker exec -i rotipilot-pg psql -U postgres -c "create role app login password 'localtest' createrole createdb bypassrls; create role anon nologin; create role authenticated nologin; grant anon, authenticated to app;"
# Run the tests (in the app directory)
TEST_POSTGRES_URL="postgres://app:localtest@127.0.0.1:54329/postgres" npm test -- src/packages/day/tests/postgres.test.ts
```
- The port is bound only to 127.0.0.1, and the password is used only for local testing.
- Result (2026-11-29): 4/4 passed.
  - A full day's demo flow gives exactly the same results on Postgres as on PGlite (`toEqual`).
  - Reopening the database does not run the migrations again.
  - Staff are refused when reading `supplier_prices`.
  - `anon` and `authenticated` cannot use anything.
  - Two people close the same Delivery at the same time: one succeeds, the other is refused, and stock is recorded only once.

## Not done yet
- Run on a real Supabase project (the user needs to register an account and put `DATABASE_URL` in `app/.env`).
- Switch Next.js on Vercel to `openPostgres`: `src/app/demo-store.ts` belongs to the frontend session, and I have written handoff notes in `.scratch/frontend/backend-handoff-2026-11-29.md`.
- With Docker in place, Vitest's default worker count is too high and the test process crashes at the native layer, so `vitest.config.ts` sets `maxWorkers: 6` (see the comment there for details).
