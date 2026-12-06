/**
 * `npm run migrate`: apply new migrations to the real shop's database, as a deploy step (spec "Runtime
 * and hosting"). The shop never migrates when a function starts. On Supabase, point
 * MIGRATION_DATABASE_URL at the session pooler (port 5432): the migration lock is a session lock, which
 * the transaction pooler (DATABASE_URL, port 6543) cannot hold. Without either URL it migrates the local
 * PGlite shop in STOCKVIA_DATA_DIR (default .data/shop). Exits non-zero when a migration fails, so the
 * deploy fails too.
 */
import { DEFAULT_SHOP_DATA_DIR, openShopDb } from "../src/packages/screens/shop.js";

const url = process.env.MIGRATION_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();
const where = url ? "the Postgres server" : `local PGlite in ${process.env.STOCKVIA_DATA_DIR?.trim() || DEFAULT_SHOP_DATA_DIR}`;
try {
  const db = await openShopDb({ ...process.env, DATABASE_URL: url }, { migrate: true });
  await db.close();
  console.log(`migrations applied on ${where}`);
} catch (error) {
  console.error(`migrations failed on ${where}: ${(error as Error).message}`);
  process.exit(1);
}
