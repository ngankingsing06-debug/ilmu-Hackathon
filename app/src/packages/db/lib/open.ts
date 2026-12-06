import { PGlite, types, type PGliteInterface, type Transaction } from "@electric-sql/pglite";
import { MIGRATIONS } from "../migrations/bundle.generated.js";

/**
 * `customer`: the public shop page (ticket real-shop/11). It has no table grant: only the published view and its functions.
 * `payments`: the HitPay webhook route and the payment status check (ticket real-shop/12). No table grant: it runs
 * `mark_paid()`, the only path to a paid order, and the helpers of those two routes.
 */
export type Role = "owner" | "staff" | "customer" | "payments";

export interface Actor {
  role: Role;
  name: string;
}

/** A connection acting as one Actor. Every statement runs as that Actor's database role. */
export interface Session {
  readonly actor: Actor;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Run several statements atomically as this Actor. */
  transaction<T>(fn: (tx: Session) => Promise<T>): Promise<T>;
}

export interface Db {
  as(actor: Actor): Session;
  close(): Promise<void>;
  /**
   * An independent copy of this database as it is now (in-memory PGlite only). The demo store seeds
   * one template per process and clones it for each visitor, instead of seeding again (frontend r6 I-2).
   */
  clone?(): Promise<Db>;
}

const DB_ROLE: Record<Role, string> = { owner: "rotipilot_owner", staff: "rotipilot_staff", customer: "rotipilot_customer_web", payments: "rotipilot_payments" };

/** The bakery's clock: days and times of day are Malaysia time, whatever the server's time zone. */
export const BAKERY_TIME_ZONE = "Asia/Kuala_Lumpur";

/**
 * The trust boundary: Sessions run SQL written in this codebase, never SQL from users. The
 * connection itself is a superuser that switches role per transaction (like Supabase's
 * authenticator), so a statement that changes role or session identity would step out of the
 * Actor's permissions. Such statements are refused outright.
 */
const ROLE_ESCAPE =
  /\b(reset|set)\s+(local\s+|session\s+)?(role|session\s+authorization)\b|\breset\s+all\b|\bset_config\s*\(\s*'(role|session_authorization)'/i;
/**
 * The migrations in the order they apply. They come from a generated module, not from the .sql
 * files on disk: a build run from another folder could not find those (review round 4, I1).
 */
export const migrationFiles = () => MIGRATIONS;

/** One open transaction on either engine (PGlite or a Postgres server). */
export interface SqlTx {
  exec(sql: string): Promise<unknown>;
  rows<T>(sql: string, params: unknown[]): Promise<T[]>;
}

// Numbers come back as JS numbers (quantities and RM amounts are small); dates stay ISO strings.
// Passed on every query, because a cloned database does not inherit the creator's parsers.
const parsers = {
  [types.NUMERIC]: (v: string) => Number(v),
  [types.INT8]: (v: string) => Number(v),
  [types.DATE]: (v: string) => v,
};

async function migrate(pg: PGliteInterface): Promise<void> {
  await pg.exec(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
  const applied = new Set((await pg.query<{ name: string }>(`select name from schema_migrations`)).rows.map((r) => r.name));
  for (const file of migrationFiles()) {
    if (applied.has(file.name)) continue;
    await pg.transaction(async (tx) => {
      await tx.exec(file.sql);
      await tx.query(`insert into schema_migrations (name) values ($1)`, [file.name]);
    });
  }
}

/** Sessions over any engine: `run` opens a transaction, runs `fn` in it, commits or rolls back. */
export function sessionOn(run: <T>(fn: (tx: SqlTx) => Promise<T>) => Promise<T>, actor: Actor): Session {
  const enter = async (tx: SqlTx) => {
    await tx.exec(`set local role ${DB_ROLE[actor.role]}`);
    // Times written without an offset (a POS export, a typed delivery time) are bakery time.
    await tx.exec(`set local timezone = '${BAKERY_TIME_ZONE}'`);
    await tx.rows(`select set_config('app.actor_name', $1, true)`, [actor.name]);
  };
  const ask = async <T>(tx: SqlTx, sql: string, params: unknown[]) => {
    if (ROLE_ESCAPE.test(sql)) throw new Error("Changing role or session identity is not allowed in a Session");
    const rows = await tx.rows<T>(sql, params);
    // No pattern catches every spelling (set_config('ro' || 'le', …)), so check who we are after
    // each statement; throwing here rolls the whole transaction back.
    const [me] = await tx.rows<{ who: string }>(`select current_user as who`, []);
    if (me?.who !== DB_ROLE[actor.role]) throw new Error("A statement changed the Session's role: not allowed in a Session");
    return rows;
  };
  return {
    actor,
    query: <T>(sql: string, params: unknown[] = []) =>
      run(async (tx) => {
        await enter(tx);
        return ask<T>(tx, sql, params);
      }),
    transaction: <T>(fn: (s: Session) => Promise<T>) =>
      run(async (tx) => {
        await enter(tx);
        const inner: Session = {
          actor,
          query: <R>(sql: string, params: unknown[] = []) => ask<R>(tx, sql, params),
          transaction: (f) => f(inner),
        };
        return fn(inner);
      }),
  };
}

// In-memory databases are cloned from one migrated template per process: starting Postgres and
// running every migration for each test made parallel test runs slow enough to time out.
let template: Promise<PGliteInterface> | undefined;
const migratedTemplate = () =>
  (template ??= PGlite.create().then(async (pg) => {
    await migrate(pg);
    return pg;
  }));

export async function openDb(options: { dataDir?: string } = {}): Promise<Db> {
  let pg: PGliteInterface;
  if (options.dataDir) {
    pg = await PGlite.create(options.dataDir);
    await migrate(pg);
  } else {
    pg = await (await migratedTemplate()).clone();
  }
  return onPglite(pg, !options.dataDir);
}

function onPglite(pg: PGliteInterface, inMemory: boolean): Db {
  const wrap = (tx: Transaction): SqlTx => ({
    exec: (sql) => tx.exec(sql),
    rows: async <T>(sql: string, params: unknown[]) => (await tx.query<T>(sql, params, { parsers })).rows,
  });
  const run = <T>(fn: (tx: SqlTx) => Promise<T>) => pg.transaction((tx) => fn(wrap(tx)));
  return {
    as: (actor) => sessionOn(run, actor),
    close: () => pg.close(),
    ...(inMemory ? { clone: async () => onPglite(await pg.clone(), true) } : {}),
  };
}
