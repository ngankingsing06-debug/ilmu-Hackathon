# 01: Database foundation and roles

**What to build:** the bakery's core records (Suppliers incl. Contract Supplier flag and return window, ingredients with unit and pack size, products, Recipes, users with role owner|staff) in Postgres via migrations, opened in-memory with PGlite; actions run as Owner or Staff and Staff can never read Recipes or prices.

**Blocked by:** None (can start immediately)

**Status:** done (2026-11-28, npm run check green, mutation-checked)

- [x] Migrations run on a fresh PGlite
- [x] As Owner, Recipes are readable; as Staff the same query returns no rows (RLS enabled + forced, non-superuser role)
- [x] As Staff, ingredient purchase prices / costs are not readable
- [x] `npm run check` passes
