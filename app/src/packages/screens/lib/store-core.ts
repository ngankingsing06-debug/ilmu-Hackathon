/**
 * What both stores share (the demo opener in index.ts, the shop opener in shop.ts): Owner-only reads
 * the screens need and the backend has no API for. No fixtures here: every value comes from the database.
 */
import { OWNER, type Db } from "../../db/index.js";
import type { PurchasingReads } from "./purchasing.js";

/** A name from a form: only the map's own keys count ("toString" is not an ingredient). */
export const own = (map: Record<string, number>, name: unknown) => (typeof name === "string" && Object.hasOwn(map, name) ? map[name] : undefined);

/**
 * What the retail Buy list is worked out from, as one word that changes when any of it does: the stock ledger,
 * the Suppliers' prices, quotes and pack sizes (a chat import writes those without moving stock), and the tracked
 * festivals. The Owner's memory keeps the Buy list until this changes (review r2 I-4: an import left it unpriced).
 */
export async function buyInputsVersion(db: Db): Promise<string> {
  const [row] = await db.as(OWNER).query<{ version: string }>(
    `select concat_ws(':',
       -- The sum too: Keep on a held extra (decide_extra) grows the received row in place, with no new id.
       (select coalesce(max(id), 0) || '/' || coalesce(sum(quantity), 0) from stock_movements),
       (select coalesce(max(id), 0) || '/' || count(*) from supplier_prices),
       (select coalesce(max(id), 0) || '/' || count(*) from supplier_quotes),
       (select coalesce(max(id), 0) || '/' || count(*) from supplier_items),
       -- The festivals tracked from the holiday list (festival-tracker): a new run or the Owner's tick on a date.
       (select count(*) || '/' || coalesce(max(updated_at)::text, '') || '/' || coalesce(max(confirmed_at)::text, '') from tracked_festivals)) as version`,
  );
  return row!.version;
}

export interface Costs {
  packSizes: Record<string, number>;
  products: string[];
  productCost: Record<string, number | null>;
  /** `${supplier}|${ingredient}` → latest RM per unit. */
  prices: Map<string, number>;
}

/**
 * Prices, pack sizes and what one of each product costs in ingredients. Read as the Owner and used only
 * by Owner screens. Backend gap (ticket 09): no API exposes Recipes, pack sizes or a supplier's price list.
 */
export async function readCosts(db: Db, retail: boolean): Promise<Costs> {
  const o = db.as(OWNER);
  const ingredients = await o.query<{ name: string; packSize: number; supplier: string | null }>(
    // The default Supplier's own pack (`supplier_items`, ticket real-shop/09) overrides the item's pack size.
    `select i.name, coalesce((select min(si.units_per_pack) from supplier_items si where si.ingredient_id = i.id and si.supplier_id = i.default_supplier_id), i.pack_size) as "packSize",
            s.name as supplier from ingredients i left join suppliers s on s.id = i.default_supplier_id`,
  );
  const quotes = await o.query<{ supplier: string; ingredient: string; unitPrice: number }>(
    `select s.name as supplier, i.name as ingredient, p.unit_price as "unitPrice"
     from supplier_prices p join suppliers s on s.id = p.supplier_id join ingredients i on i.id = p.ingredient_id order by p.quoted_on`,
  );
  const prices = new Map(quotes.map((q) => [`${q.supplier}|${q.ingredient}`, Number(q.unitPrice)]));
  const recipes = retail ? [] : await o.query<{ product: string; ingredient: string; perUnit: number }>(
    `select p.name as product, i.name as ingredient, r.quantity_per_unit as "perUnit" from recipes r join products p on p.id = r.product_id join ingredients i on i.id = r.ingredient_id`,
  );
  const products = (await o.query<{ name: string }>(`select name from products order by name`)).map((p) => p.name);
  const supplierOf = new Map(ingredients.map((i) => [i.name, i.supplier]));
  const productCost: Record<string, number | null> = {};
  for (const product of products) {
    if (retail) {
      productCost[product] = prices.get(`${supplierOf.get(product)}|${product}`) ?? null;
      continue;
    }
    let cost: number | null = 0;
    for (const r of recipes.filter((x) => x.product === product)) {
      const price = prices.get(`${supplierOf.get(r.ingredient)}|${r.ingredient}`);
      cost = price === undefined || cost === null ? null : cost + Number(r.perUnit) * price;
    }
    productCost[product] = cost === null ? null : Math.round(cost * 10_000) / 10_000;
  }
  return { packSizes: Object.fromEntries(ingredients.map((i) => [i.name, Number(i.packSize)])), products, productCost, prices };
}

/** Owner-only reads the purchasing screens need and the backend has no API for. */
export function purchasingReads(db: Db): PurchasingReads {
  const o = () => db.as(OWNER);
  return {
    suppliers: () =>
      o().query<{ id: number; name: string; whatsapp: string; contract: boolean; rule: boolean | null; sample: boolean }>(
        `select s.id, s.name, s.whatsapp, s.is_contract as contract, r.may_negotiate as rule,
                coalesce((select bool_and(q.source = 'sample') from supplier_quotes q where q.supplier_id = s.id), false) as sample
         from suppliers s left join agent_supplier_rules r on r.supplier_id = s.id order by s.name`,
      ),
    maxOrderTotal: async () => (await o().query<{ max: number | null }>(`select max_order_total as max from agent_settings where id = 1`))[0]?.max ?? null,
    items: () =>
      o().query<{ id: number; limit: number | null; contract: boolean }>(
        `select i.id, l.max_unit_price as "limit", coalesce(s.is_contract, false) as contract
         from ingredients i left join agent_item_limits l on l.ingredient_id = i.id left join suppliers s on s.id = i.default_supplier_id`,
      ),
    negotiationIds: async () => (await o().query<{ id: number }>(`select id from negotiations order by id`)).map((r) => Number(r.id)),
    recordPrice: async (ingredientId) =>
      (await o().query<{ price: number }>(
        `select p.unit_price as price from ingredients i join supplier_prices p on p.ingredient_id = i.id and p.supplier_id = i.default_supplier_id
         where i.id = $1 order by p.quoted_on desc, p.id desc limit 1`, [ingredientId],
      ))[0]?.price ?? null,
    sentAt: async (orderIds) => {
      if (!orderIds.length) return null;
      const [row] = await o().query<{ at: string | Date | null }>(`select max(sent_at) as at from purchase_orders where id = any($1::bigint[])`, [orderIds]);
      if (!row?.at) return null;
      // Shown in the shop's time (Malaysia, UTC+8 all year).
      const local = new Date(new Date(row.at).getTime() + 8 * 3_600_000).toISOString().slice(0, 19);
      return `${local}+08:00`;
    },
    replyFee: async (negotiationId) => {
      const [r] = await o().query<{ fee: number | null; free: number | null }>(
        `select q.delivery_fee as fee, q.free_delivery_from as free from negotiations n join supplier_quotes q on q.id = n.reply_quote_id where n.id = $1`,
        [negotiationId],
      );
      return r ? { deliveryFee: r.fee === null ? null : Number(r.fee), freeDeliveryFrom: r.free === null ? null : Number(r.free) } : null;
    },
    replyQuote: async (negotiationId) =>
      (await o().query<{ unitPrice: number; arrivesOn: string }>(
        `select q.unit_price as "unitPrice", q.arrives_on as "arrivesOn" from negotiations n join supplier_quotes q on q.id = n.reply_quote_id where n.id = $1`,
        [negotiationId],
      ))[0] ?? null,
  };
}
