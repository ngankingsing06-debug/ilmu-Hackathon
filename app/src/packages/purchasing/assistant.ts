/**
 * The AI Purchasing Assistant's facts and limits (grilling-log Q39, ADR-0007), from the database:
 * the Owner's limits (most per unit of an item, most per order, which Suppliers may be negotiated
 * with; a contract Supplier never), the best recent price with who quoted it and when, and a
 * Supplier's reply saved as a quote. Owner only: the database refuses Staff.
 */
import type { Session } from "../db/index.js";
import type { QuoteSource } from "./supplier-quotes.js";

/** Only quotes from the last this many days count as recent. */
const RECENT_DAYS = 30;

export interface AssistantLimits {
  /** RM per unit; null when the Owner has not set one (then nothing is negotiated). */
  maxUnitPrice: number | null;
  maxOrderTotal: number | null;
  mayNegotiate: boolean;
  /** Why it may not negotiate, in words for the Owner; null when it may. */
  why: string | null;
}

/** What a Supplier's reply said (the reader's values; null where the reply was silent). */
export interface ReplyValues {
  unitPrice: number | null;
  arrivesOn: string | null;
  validUntil: string | null;
  deliveryFee: number | null;
  freeDeliveryFrom: number | null;
  minimumQuantity: number | null;
}

export interface PurchasingAssistant {
  setItemLimit(ingredientId: number, maxUnitPrice: number | null): Promise<void>;
  setOrderLimit(maxOrderTotal: number | null): Promise<void>;
  setMayNegotiate(supplierId: number, may: boolean): Promise<void>;
  limits(input: { ingredientId: number; supplierId: number }): Promise<AssistantLimits>;
  /**
   * Spec story 23: per item, the last known price (any Supplier: chat backfill, a delivery, a price list or a
   * reply; never a held or sample quote) and the default limit, that price + 10% to the nearest 10 sen.
   */
  suggestedLimits(): Promise<Map<number, { lastPrice: number; suggested: number }>>;
  /**
   * The lowest real price (never a sample) another Supplier quoted for the item in the last 30 days, for
   * the same deal (its minimum order is no more than `quantity`), and where it came from.
   */
  bestRecentPrice(input: { ingredientId: number; excludingSupplierId: number; quantity: number; today: string }): Promise<
    { unitPrice: number; supplier: string; quotedOn: string; source: QuoteSource } | null
  >;
  /**
   * Save a reply as a quote. The reply must give a unit price and an arrival day. Delivery terms and
   * the minimum it does not state are kept from the Supplier's last quote for the item, and returned
   * as `kept` so the screen can mark them; a price with no end date holds for today only.
   */
  saveReply(input: { supplierId: number; ingredientId: number; today: string; text: string; reading: ReplyValues; held?: boolean }): Promise<{
    quoteId: number;
    kept: { deliveryFee: number | null; freeDeliveryFrom: number | null; minimumQuantity: number; from: string } | null;
  }>;
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function purchasingAssistantFor(session: Session): PurchasingAssistant {
  return {
    async setItemLimit(ingredientId, maxUnitPrice) {
      if (maxUnitPrice === null) await session.query(`delete from agent_item_limits where ingredient_id = $1`, [ingredientId]);
      else {
        await session.query(
          `insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, $2)
           on conflict (ingredient_id) do update set max_unit_price = excluded.max_unit_price`,
          [ingredientId, maxUnitPrice],
        );
      }
    },

    async setOrderLimit(maxOrderTotal) {
      await session.query(`update agent_settings set max_order_total = $1 where id = 1`, [maxOrderTotal]);
    },

    async setMayNegotiate(supplierId, may) {
      await session.query(
        `insert into agent_supplier_rules (supplier_id, may_negotiate) values ($1, $2)
         on conflict (supplier_id) do update set may_negotiate = excluded.may_negotiate`,
        [supplierId, may],
      );
    },

    async limits({ ingredientId, supplierId }) {
      const [row] = await session.query<{ item: string; unit: string; supplier: string; contract: boolean; rule: boolean | null; maxUnitPrice: number | null; maxOrderTotal: number | null }>(
        `select i.name as item, i.unit, s.name as supplier, s.is_contract as contract, r.may_negotiate as rule,
                l.max_unit_price as "maxUnitPrice", (select max_order_total from agent_settings where id = 1) as "maxOrderTotal"
         from ingredients i cross join suppliers s
         left join agent_item_limits l on l.ingredient_id = i.id
         left join agent_supplier_rules r on r.supplier_id = s.id
         where i.id = $1 and s.id = $2`,
        [ingredientId, supplierId],
      );
      if (!row) throw new Error("No such item or Supplier");
      const why = row.contract
        ? `${row.supplier} has a contract: its price is never negotiated`
        : row.rule === false
          ? `You chose not to negotiate with ${row.supplier}`
          : row.maxUnitPrice === null
            ? `Set the most you would pay per ${row.unit} for ${row.item} first`
            : null;
      return { maxUnitPrice: row.maxUnitPrice, maxOrderTotal: row.maxOrderTotal, mayNegotiate: why === null, why };
    },

    async suggestedLimits() {
      const rows = await session.query<{ id: number; price: string }>(
        `select distinct on (ingredient_id) ingredient_id as id, unit_price::text as price
         from (select ingredient_id, unit_price, quoted_on, 0 as rank, id from supplier_prices
               union all
               select ingredient_id, unit_price, quoted_on, 1 as rank, id from supplier_quotes where not held and source <> 'sample') p
         where unit_price > 0
         order by ingredient_id, quoted_on desc, rank desc, id desc`,
      );
      return new Map(rows.map((r) => {
        const lastPrice = Number(r.price);
        // Sen, then tenths of a ringgit: 11.60 → 12.76 → 12.80 (no float drift at the half).
        const suggested = Math.round(Math.round(lastPrice * 110) / 10) / 10;
        return [Number(r.id), { lastPrice, suggested }];
      }));
    },

    async bestRecentPrice({ ingredientId, excludingSupplierId, quantity, today }) {
      const [best] = await session.query<{ unitPrice: number; supplier: string; quotedOn: string; source: QuoteSource }>(
        `select q.unit_price as "unitPrice", s.name as supplier, q.quoted_on as "quotedOn", q.source
         from supplier_quotes q join suppliers s on s.id = q.supplier_id
         where not q.held and q.ingredient_id = $1 and q.supplier_id <> $2 and q.source <> 'sample' and q.minimum_quantity <= $5 and q.quoted_on between $3 and $4
         order by q.unit_price, q.quoted_on desc, q.id desc limit 1`,
        [ingredientId, excludingSupplierId, addDays(today, -RECENT_DAYS), today, quantity],
      );
      return best ?? null;
    },

    async saveReply({ supplierId, ingredientId, today, text, reading, held = false }) {
      const [supplier] = await session.query<{ name: string }>(`select name from suppliers where id = $1`, [supplierId]);
      const gaps = [reading.unitPrice === null ? "no unit price" : null, reading.arrivesOn === null ? "no arrival day" : null].filter(Boolean);
      if (gaps.length) throw new Error(`The reply gives ${gaps.join(", ")}: ask ${supplier?.name ?? "the Supplier"}`);
      const [last] = await session.query<{ deliveryFee: number | null; freeDeliveryFrom: number | null; minimumQuantity: number; quotedOn: string }>(
        `select delivery_fee as "deliveryFee", free_delivery_from as "freeDeliveryFrom", minimum_quantity as "minimumQuantity", quoted_on as "quotedOn"
         from supplier_quotes where supplier_id = $1 and ingredient_id = $2 order by quoted_on desc, id desc limit 1`,
        [supplierId, ingredientId],
      );
      const silent = reading.deliveryFee === null && reading.freeDeliveryFrom === null;
      const deliveryFee = silent ? (last?.deliveryFee ?? null) : reading.deliveryFee;
      const freeDeliveryFrom = silent ? (last?.freeDeliveryFrom ?? null) : reading.freeDeliveryFrom;
      const minimumQuantity = reading.minimumQuantity ?? last?.minimumQuantity ?? 0;
      const [row] = await session.query<{ id: number }>(
        `insert into supplier_quotes (supplier_id, ingredient_id, unit_price, delivery_fee, free_delivery_from, minimum_quantity,
                                      quoted_on, arrives_on, valid_until, source, reply_text, held)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'reply', $10, $11) returning id`,
        [supplierId, ingredientId, reading.unitPrice, deliveryFee, freeDeliveryFrom, minimumQuantity, today, reading.arrivesOn, reading.validUntil ?? today, text, held],
      );
      const kept = last && (silent || reading.minimumQuantity === null)
        ? { deliveryFee: silent ? last.deliveryFee : reading.deliveryFee, freeDeliveryFrom: silent ? last.freeDeliveryFrom : reading.freeDeliveryFrom, minimumQuantity, from: last.quotedOn }
        : null;
      return { quoteId: row!.id, kept };
    },
  };
}
