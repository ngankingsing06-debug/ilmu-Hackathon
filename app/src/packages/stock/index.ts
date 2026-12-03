/**
 * The stock ledger. On-hand stock is the sum of movements (received, consumed, waste,
 * adjustment); there is no stored "current stock" to drift out of sync. Expiry dates ride on
 * the received movements, so "usable on a date" and the use-first list are derived too.
 */
import { BAKERY_TIME_ZONE, type Session } from "../db/index.js";
import { daysBetween, remainingLots, type LedgerRow, type Lot } from "./lib/lots.js";

export type { Lot } from "./lib/lots.js";

/** The bakery's calendar day of a moment, as YYYY-MM-DD. */
const bakeryDate = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: BAKERY_TIME_ZONE }).format(at);

export type MovementKind = "received" | "consumed" | "waste" | "adjustment";

export interface Movement {
  ingredientId: number;
  /** Signed: positive for received, negative for consumed and waste. */
  quantity: number;
  kind: MovementKind;
  occurredAt: string;
  deliveryLineId?: number | null;
  expiryDate?: string | null;
  note?: string | null;
}

export interface UseFirstLot {
  ingredient: string;
  remaining: number;
  expiryDate: string;
  /** Days until expiry from `today`; negative when already expired. */
  daysLeft: number;
}

/** A lot to use first, as Staff see it: no quantity, so no Recipe can be worked out (grilling-log Q27). */
export interface ExpiringLot {
  ingredientId: number;
  ingredient: string;
  unit: string;
  expiryDate: string;
  daysLeft: number;
}

export interface Stock {
  /**
   * Ingredients with stock left that expire within `withinDays` of `today`, soonest first, one row
   * per ingredient and expiry date. Staff may call it: it never says how much is left.
   */
  expiringSoon(input: { today: string; withinDays: number }): Promise<ExpiringLot[]>;
  record(movement: Movement): Promise<void>;
  /** Ingredient name → quantity on hand. Ingredients at zero are left out. */
  onHand(): Promise<Record<string, number>>;
  /** Ingredient name → quantity that will still be good on `date` (lots expiring before it are left out). */
  usableOn(date: string): Promise<Record<string, number>>;
  /** Lots with something left that expire within `withinDays` of `today`, soonest first. */
  useFirst(input: { today: string; withinDays: number }): Promise<UseFirstLot[]>;
  /** Every lot that came in, with what is left of it now (used stock taken from lots in time order). */
  lots(throughDate?: string): Promise<Lot[]>;
  /**
   * Record Waste: ingredients that went bad in the shop. Never more than what is on hand.
   * `expiryDate` names the lot thrown away (a use-first row knows it); without it, Waste comes out
   * of lots already expired that day first.
   */
  waste(input: { ingredientId: number; quantity: number; at: string; reason: string; expiryDate?: string | null }): Promise<void>;
  /** Owner only (it needs prices): Waste between two local dates, with its value at the latest known price. */
  wasteReport(input: { from: string; to: string }): Promise<WasteLine[]>;
}

export interface WasteLine {
  ingredient: string;
  quantity: number;
  /** null when no price is known for the ingredient. */
  value: number | null;
  reasons: string[];
}

/**
 * `ledger` reads the stock ledger for `expiringSoon` only, which Staff may call although they
 * cannot read the ledger themselves; the answer carries no quantities.
 */
export function stockFor(session: Session, ledger: Session = session): Stock {
  async function lots(s: Session = session, throughDate?: string): Promise<Lot[]> {
    const rows = await s.query<LedgerRow>(
      `select i.name as ingredient, m.quantity, m.expiry_date as "expiryDate", m.occurred_at as "occurredAt", m.kind
       from stock_movements m join ingredients i on i.id = m.ingredient_id
       where $1::date is null or (m.occurred_at at time zone '${BAKERY_TIME_ZONE}')::date <= $1
       order by m.id`, [throughDate ?? null],
    );
    return remainingLots(rows, bakeryDate);
  }

  return {
    async expiringSoon({ today, withinDays }) {
      const ingredients = new Map(
        (await session.query<{ id: number; name: string; unit: string }>(`select id, name, unit from ingredients`)).map((i) => [i.name, i]),
      );
      const seen = new Set<string>();
      const rows: ExpiringLot[] = [];
      for (const lot of await lots(ledger)) {
        if (lot.remaining <= 0 || lot.expiryDate === null || daysBetween(today, lot.expiryDate) > withinDays) continue;
        const key = `${lot.ingredient}|${lot.expiryDate}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const i = ingredients.get(lot.ingredient)!;
        rows.push({ ingredientId: i.id, ingredient: lot.ingredient, unit: i.unit, expiryDate: lot.expiryDate, daysLeft: daysBetween(today, lot.expiryDate) });
      }
      return rows.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.ingredient.localeCompare(b.ingredient));
    },

    async waste({ ingredientId, quantity, at, reason, expiryDate = null }) {
      // Staff record Waste without being able to read the ledger: the function checks on-hand stock (migration 0005, 0008).
      await session.query(`select record_waste($1, $2, $3, $4, $5)`, [ingredientId, quantity, at, reason, expiryDate]);
    },

    lots: (throughDate) => lots(session, throughDate),

    async wasteReport({ from, to }) {
      const rows = await session.query<{ ingredient: string; quantity: number; unitPrice: number | null; reasons: string[] | null }>(
        `select i.name as ingredient, -sum(m.quantity) as quantity,
                array_agg(distinct m.note) filter (where m.note is not null) as reasons,
                coalesce(
                  (select l.unit_price from delivery_lines l join deliveries d on d.id = l.delivery_id
                   where l.ingredient_id = i.id and l.unit_price is not null order by d.received_at desc limit 1),
                  (select p.unit_price from supplier_prices p where p.ingredient_id = i.id order by p.quoted_on desc limit 1)
                ) as "unitPrice"
         from stock_movements m join ingredients i on i.id = m.ingredient_id
         where m.kind = 'waste' and (m.occurred_at at time zone '${BAKERY_TIME_ZONE}')::date between $1 and $2
         group by i.id, i.name order by i.name`,
        [from, to],
      );
      return rows.map((r) => ({
        ingredient: r.ingredient,
        quantity: r.quantity,
        value: r.unitPrice === null ? null : Math.round(r.quantity * r.unitPrice * 100) / 100,
        reasons: r.reasons ?? [],
      }));
    },

    async record(m) {
      await session.query(
        `insert into stock_movements (ingredient_id, quantity, kind, occurred_at, delivery_line_id, expiry_date, note)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [m.ingredientId, m.quantity, m.kind, m.occurredAt, m.deliveryLineId ?? null, m.expiryDate ?? null, m.note ?? null],
      );
    },

    async onHand() {
      const rows = await session.query<{ name: string; quantity: number }>(
        `select i.name, sum(m.quantity) as quantity
         from stock_movements m join ingredients i on i.id = m.ingredient_id
         group by i.name having sum(m.quantity) <> 0 order by i.name`,
      );
      return Object.fromEntries(rows.map((r) => [r.name, r.quantity]));
    },

    async usableOn(date) {
      const usable: Record<string, number> = {};
      for (const lot of await lots()) {
        if (lot.remaining <= 0 || (lot.expiryDate !== null && lot.expiryDate < date)) continue;
        usable[lot.ingredient] = Math.round(((usable[lot.ingredient] ?? 0) + lot.remaining) * 1000) / 1000;
      }
      return usable;
    },

    async useFirst({ today, withinDays }) {
      return (await lots())
        .filter((lot) => lot.remaining > 0 && lot.expiryDate !== null && daysBetween(today, lot.expiryDate) <= withinDays)
        .map((lot) => ({
          ingredient: lot.ingredient,
          remaining: lot.remaining,
          expiryDate: lot.expiryDate!,
          daysLeft: daysBetween(today, lot.expiryDate!),
        }))
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.ingredient.localeCompare(b.ingredient));
    },
  };
}
