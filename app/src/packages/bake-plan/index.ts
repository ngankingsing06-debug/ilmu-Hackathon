/**
 * The Bake Plan: how many of each product to bake on a date. The system proposes it the night
 * before; in the morning the baker confirms it ("done as planned", or with changes), which
 * records the day's production and consumes ingredients by Recipe exactly once.
 */
import type { Session } from "../db/index.js";

export interface BakePlanItem {
  productId: number;
  product: string;
  planned: number;
  /** What was actually baked; null until the day is confirmed. */
  actual: number | null;
  reason: string | null;
  confirmed: boolean;
}

export interface BakePlan {
  /** Write (or replace) the plan for a date. Refused once that date's production is confirmed. */
  set(date: string, items: { productId: number; planned: number; reason?: string | null }[]): Promise<void>;
  get(date: string): Promise<BakePlanItem[]>;
  /**
   * `changes`: product name → what was really baked, only for products that differed from the plan.
   * Refused before the day starts in the bakery. Production is recorded even when stock runs out;
   * `shortOf` names the ingredients now below zero (names only, never quantities).
   */
  confirm(
    date: string,
    input: {
      at: string;
      changes?: Record<string, number>;
      /** Product name → why its number differs from the plan (grilling-log Q23). Kept in `change_reason`. */
      reasons?: Record<string, string>;
    },
  ): Promise<{ shortOf: string[] }>;
  /**
   * Owner only (Staff are refused by the database): how many of each product the bakery usually
   * bakes a day. It stands in for production on days before the first Bake Plan (grilling-log Q29).
   */
  setUsual(items: { productId: number; usualDaily: number | null }[]): Promise<void>;
  /** Owner only: fix a confirmed number. Stock moves by the difference × Recipe and the reason is kept. */
  correct(date: string, input: { productId: number; actual: number; at: string; reason: string }): Promise<void>;
}

/** More of one product in a day than any small bakery bakes: a typo (the column is a Postgres integer). */
const MAX_BAKED = 100_000;
const MAX_REASON = 500;

export function bakePlanFor(session: Session): BakePlan {
  const read = (s: Session, date: string) =>
    s.query<BakePlanItem>(
      `select b.product_id as "productId", p.name as product, b.planned_quantity as planned, b.actual_quantity as actual,
              b.reason, b.confirmed_at is not null as confirmed
       from bake_plans b join products p on p.id = b.product_id where b.bake_date = $1 order by p.name`,
      [date],
    );

  return {
    async setUsual(items) {
      for (const { usualDaily } of items) {
        if (usualDaily !== null && !(Number.isInteger(usualDaily) && usualDaily >= 0 && usualDaily <= MAX_BAKED)) {
          throw new Error(`The usual daily amount must be a whole number from 0 to ${MAX_BAKED}`);
        }
      }
      await session.transaction(async (tx) => {
        for (const { productId, usualDaily } of items) {
          const updated = await tx.query(`update products set usual_daily = $2 where id = $1 returning id`, [productId, usualDaily]);
          if (!updated.length) throw new Error(`Product ${productId} does not exist`);
        }
      });
    },

    async set(date, items) {
      await session.transaction(async (tx) => {
        if ((await read(tx, date)).some((i) => i.confirmed)) {
          throw new Error(`Production on ${date} is already confirmed: its Bake Plan can no longer change`);
        }
        await tx.query(`delete from bake_plans where bake_date = $1`, [date]);
        for (const item of items) {
          await tx.query(`insert into bake_plans (bake_date, product_id, planned_quantity, reason) values ($1, $2, $3, $4)`, [
            date,
            item.productId,
            item.planned,
            item.reason ?? null,
          ]);
        }
      });
    },

    get: (date) => read(session, date),

    async confirm(date, { at, changes = {}, reasons = {} }) {
      // A baker's typo is answered in words, not with a Postgres error (review round 2, N1).
      const wrong = Object.entries(changes).flatMap(([product, n]) =>
        !Number.isInteger(n) || n < 0
          ? [`${product}: ${n} is not a whole number of products`]
          : n > MAX_BAKED
            ? [`${product}: ${n} is more than ${MAX_BAKED}`]
            : [],
      );
      if (wrong.length) throw new Error(`Check the numbers baked: ${wrong.join("; ")}`);
      const long = Object.entries(reasons).filter(([, r]) => r.length > MAX_REASON);
      if (long.length) throw new Error(`A reason is at most ${MAX_REASON} characters: ${long.map(([p]) => p).join(", ")}`);
      // One database function records production and consumes ingredients by Recipe, so the
      // baker never needs to read a Recipe or write a stock row (migration 0005).
      return session.transaction(async (tx) => {
        const [row] = await tx.query<{ shortOf: string[] }>(`select confirm_bake_day($1, $2, $3::jsonb, $4) as "shortOf"`, [
          date,
          at,
          JSON.stringify(changes),
          tx.actor.name,
        ]);
        if (Object.keys(reasons).length) await tx.query(`select save_change_reasons($1, $2::jsonb)`, [date, JSON.stringify(reasons)]);
        return { shortOf: row!.shortOf };
      });
    },

    async correct(date, { productId, actual, at, reason }) {
      if (!(Number.isInteger(actual) && actual >= 0 && actual <= MAX_BAKED)) {
        throw new Error(`Check the number: ${actual} is not a whole number from 0, or is more than ${MAX_BAKED}`);
      }
      await session.query(`select correct_production($1, $2, $3, $4, $5, $6)`, [date, productId, actual, at, reason, session.actor.name]);
    },
  };
}
