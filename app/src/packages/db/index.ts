/**
 * The bakery's database. `openDb()` gives an in-memory Postgres (PGlite) with all migrations
 * applied; pass `dataDir` to keep data on disk. Every query runs as an Actor's database role,
 * so what Staff may not see (Recipes, prices) is enforced by Postgres, not by callers.
 */
export { BAKERY_TIME_ZONE, openDb } from "./lib/open.js";
/** The same database on a Postgres server (Supabase): `openPostgres({ url: process.env.DATABASE_URL })`. */
export { openPostgres } from "./lib/postgres.js";
/** Every migration as text, in order (generated from migrations/*.sql by `npm run migrations:bundle`). */
export { MIGRATIONS } from "./migrations/bundle.generated.js";
export type { Actor, Db, Role, Session } from "./lib/open.js";
import type { Actor } from "./lib/open.js";

export const OWNER: Actor = { role: "owner", name: "Owner" };
export const STAFF: Actor = { role: "staff", name: "Staff" };
