import pg from "pg";
import { migrationFiles, sessionOn, type Db, type RunSession, type SqlTx } from "./open.js";

/**
 * The same database on a Postgres server (Supabase in production, ADR-0004). The connection's user
 * is not a superuser there: it owns the tables and switches to the Actor's role in each
 * transaction, as `openDb` does on PGlite. Same migrations, same Sessions, same trust boundary.
 */

// Numbers come back as JS numbers and dates as ISO strings, as on PGlite (open.ts).
const NUMERIC = 1700;
const INT8 = 20;
const DATE = 1082;
const types = {
  getTypeParser: ((oid: number, format?: "text" | "binary") => {
    if (oid === NUMERIC || oid === INT8) return (v: string) => Number(v);
    if (oid === DATE) return (v: string) => v;
    return pg.types.getTypeParser(oid, format);
  }) as typeof pg.types.getTypeParser,
};

/** Two servers starting at once must not run the same migration twice. */
const MIGRATION_LOCK = 72_640_001;

async function migrate(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`select pg_advisory_lock($1)`, [MIGRATION_LOCK]);
    await client.query(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
    const applied = new Set((await client.query<{ name: string }>(`select name from schema_migrations`)).rows.map((r) => r.name));
    for (const file of migrationFiles()) {
      if (applied.has(file.name)) continue;
      try {
        await client.query("begin");
        await client.query(file.sql);
        await client.query(`insert into schema_migrations (name) values ($1)`, [file.name]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`Migration ${file.name} failed: ${(error as Error).message}`);
      }
    }
  } finally {
    await client.query(`select pg_advisory_unlock($1)`, [MIGRATION_LOCK]).catch(() => undefined);
    client.release();
  }
}

/**
 * `migrate` (default true): apply new migrations first. The real shop passes false: through Supabase's
 * transaction pooler the session advisory lock above and its unlock can land on different server
 * connections, so migrations run only as a deploy step (`npm run migrate`, session pooler).
 * `maxConnections`: 1 per serverless function instance, as Supabase recommends.
 */
export async function openPostgres(options: { url: string; maxConnections?: number; migrate?: boolean }): Promise<Db> {
  const pool = new pg.Pool({ connectionString: options.url, max: options.maxConnections ?? 5, types });
  if (options.migrate ?? true) {
    try {
      await migrate(pool);
    } catch (error) {
      await pool.end().catch(() => undefined);
      throw error;
    }
  }
  return onPool(pool);
}

/** The part of a pg.Pool the Sessions use (a test passes a fake that records what is sent). */
export interface PoolLike {
  connect(): Promise<{ query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>; release(): void }>;
  end(): Promise<void>;
}

/**
 * Sessions over a pool. Each statement is a round trip to the server, so the frame rides with BEGIN and COMMIT
 * (simple-query strings of two statements): a Session's query is 3 round trips, not 7 (diagnosis 2026-12-07).
 * When `leave` raises, the COMMIT after it never runs and the transaction is rolled back.
 */
export function onPool(pool: PoolLike): Db {
  const run: RunSession = async (fn, frame) => {
    const client = await pool.connect();
    try {
      await client.query(`begin; ${frame.enter}`);
      const tx: SqlTx = {
        exec: (sql) => client.query(sql),
        rows: async <R>(sql: string, params: unknown[]) => (await client.query(sql, params)).rows as R[],
      };
      const result = await fn(tx);
      await client.query(`${frame.leave}; commit`);
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };
  return {
    as: (actor) => sessionOn(run, actor),
    close: () => pool.end(),
  };
}
