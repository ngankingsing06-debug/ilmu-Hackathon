/**
 * "Roti Kita Bakery": a made-up bakery for demos and end-to-end tests. `seedDemoBakery` fills a
 * fresh database with Suppliers, ingredients, products, Recipes, prices, opening stock and
 * 8 weeks of POS history (5 Oct – 29 Nov 2026) ending the day before DEMO.today.
 * All data is invented; see lib/generate.ts for the patterns planted in the sales.
 */
import { bakePlanFor } from "../bake-plan/index.js";
import { OWNER, type Db } from "../db/index.js";
import { salesFor } from "../sales/index.js";
import { stockFor } from "../stock/index.js";
import { datesBetween, demandOn, posCsv, producedOn, PRODUCTS } from "./lib/generate.js";

export const DEMO = {
  bakeryName: "Roti Kita Bakery",
  historyFrom: "2026-10-05",
  historyTo: "2026-11-29",
  /** A Monday. Tomorrow is a Tuesday, the day Kaya roll keeps selling out. */
  today: "2026-11-30",
  tomorrow: "2026-12-01",
} as const;

/** Today's sales as the POS would export them at closing. */
export const demoPosCsvForToday = () => posCsv([DEMO.today]);

/** Scripted answers for the mock Vision: the photos Staff take during the demo day. */
export const DEMO_PHOTOS: Record<string, unknown> = {
  "eggs-invoice.jpg": {
    supplier: "Ladang Telur", date: DEMO.today, total: 135.0,
    lines: [{ item: "Eggs grade A (10 trays)", quantity: 300, unit: "pcs", unit_price: 0.45, line_total: 135.0 }],
  },
  "eggs-goods.jpg": {
    overall: "spoiled", hidden_or_unclear: "", confidence: 0.9,
    items: [{ name: "Eggs", count_visible: 300, count_defective: 6, status: "spoiled", defects: ["cracked shells"], evidence: "6 eggs cracked or leaking across two trays" }],
  },
  "cream-invoice.jpg": {
    supplier: "Dairy Segar", date: DEMO.today, total: 75.0,
    lines: [{ item: "Whipping cream 1L", quantity: 6, unit: "l", unit_price: 12.5, line_total: 75.0 }],
  },
  "cream-goods.jpg": {
    overall: "fresh", hidden_or_unclear: "", confidence: 0.93,
    items: [{ name: "Cream", count_visible: 6, count_defective: 0, status: "fresh", defects: [], evidence: "cartons sealed and dry" }],
  },
  "cream-label.jpg": { product: "Whipping cream 1L", expiry_date: "2026-12-06", date_text_seen: "EXP 06/12/2026", legible: true },
};

const SUPPLIERS = [
  { name: "Kilang Tepung Maju", whatsapp: "60111000001", isContract: true, returnWindowHours: 48 },
  { name: "Dairy Segar", whatsapp: "60111000002", isContract: false, returnWindowHours: 24 },
  { name: "Ladang Telur", whatsapp: "60111000003", isContract: false, returnWindowHours: 24 },
  { name: "Kedai Runcit Hock", whatsapp: "60111000004", isContract: false, returnWindowHours: 24 },
];

const INGREDIENTS = [
  { name: "Flour", unit: "kg", packSize: 25, buffer: 5, supplier: "Kilang Tepung Maju", opening: 20, expiry: null },
  { name: "Butter", unit: "kg", packSize: 1, buffer: 2, supplier: "Dairy Segar", opening: 5, expiry: "2026-12-20" },
  { name: "Eggs", unit: "pcs", packSize: 30, buffer: 30, supplier: "Ladang Telur", opening: 120, expiry: null },
  { name: "Sugar", unit: "kg", packSize: 1, buffer: 3, supplier: "Kilang Tepung Maju", opening: 10, expiry: null },
  { name: "Cream", unit: "l", packSize: 1, buffer: 1, supplier: "Dairy Segar", opening: 3, expiry: "2026-12-03" },
  { name: "Kaya", unit: "kg", packSize: 1, buffer: 1, supplier: "Kedai Runcit Hock", opening: 3, expiry: "2026-12-30" },
  { name: "Chocolate", unit: "kg", packSize: 1, buffer: 1, supplier: "Kedai Runcit Hock", opening: 2, expiry: null },
] as const;

/** Recipe: ingredient quantity for ONE unit of the product. */
const RECIPES: Record<string, Record<string, number>> = {
  "Kaya roll": { Flour: 0.06, Butter: 0.01, Eggs: 0.2, Sugar: 0.01, Kaya: 0.02 },
  "Pandan roll": { Flour: 0.06, Butter: 0.01, Eggs: 0.2, Sugar: 0.012 },
  "Coffee bun": { Flour: 0.07, Butter: 0.02, Eggs: 0.1, Sugar: 0.01 },
  "Egg tart": { Flour: 0.03, Butter: 0.015, Eggs: 1, Sugar: 0.01, Cream: 0.02 },
  "Butter croissant": { Flour: 0.06, Butter: 0.03, Eggs: 0.1 },
  "Chocolate muffin": { Flour: 0.05, Butter: 0.02, Eggs: 0.5, Sugar: 0.02, Chocolate: 0.03 },
};

/** [supplier, ingredient, RM per unit, quoted on]. Flour and Butter each have a cheaper quote from another Supplier. */
const PRICES: [string, string, number, string][] = [
  ["Kilang Tepung Maju", "Flour", 3.2, "2026-11-01"],
  ["Kedai Runcit Hock", "Flour", 2.9, "2026-11-22"], // cheaper, but Kilang Tepung Maju is a Contract Supplier
  ["Dairy Segar", "Butter", 18.5, "2026-11-10"],
  ["Kedai Runcit Hock", "Butter", 17.2, "2026-11-20"], // cheaper, and Dairy Segar has no contract
  ["Ladang Telur", "Eggs", 0.45, "2026-11-15"],
  ["Kilang Tepung Maju", "Sugar", 2.8, "2026-11-01"],
  ["Dairy Segar", "Cream", 12.5, "2026-11-10"],
  ["Kedai Runcit Hock", "Kaya", 9.0, "2026-11-12"],
  ["Kedai Runcit Hock", "Chocolate", 22.0, "2026-11-12"],
];

export interface DemoBakeryIds {
  supplierId: Record<string, number>;
  ingredientId: Record<string, number>;
  productId: Record<string, number>;
}

export async function seedDemoBakery(db: Db): Promise<DemoBakeryIds> {
  const o = db.as(OWNER);
  const ids = async (sql: string, params: unknown[]) =>
    Object.fromEntries((await o.query<{ id: number; name: string }>(sql, params)).map((r) => [r.name, r.id])) as Record<string, number>;

  const supplierId = await ids(
    `insert into suppliers (name, whatsapp, is_contract, return_window_hours)
     select * from unnest($1::text[], $2::text[], $3::boolean[], $4::int[]) returning id, name`,
    [SUPPLIERS.map((s) => s.name), SUPPLIERS.map((s) => s.whatsapp), SUPPLIERS.map((s) => s.isContract), SUPPLIERS.map((s) => s.returnWindowHours)],
  );
  const ingredientId = await ids(
    `insert into ingredients (name, unit, pack_size, buffer_quantity, default_supplier_id)
     select * from unnest($1::text[], $2::text[], $3::numeric[], $4::numeric[], $5::bigint[]) returning id, name`,
    [INGREDIENTS.map((i) => i.name), INGREDIENTS.map((i) => i.unit), INGREDIENTS.map((i) => i.packSize), INGREDIENTS.map((i) => i.buffer), INGREDIENTS.map((i) => supplierId[i.supplier])],
  );
  // The name Dairy Segar's invoices use for Cream ("Whipping cream 1L"), saved by the Owner.
  await o.query(`update ingredients set aliases = '{Whipping cream}' where name = 'Cream'`);
  const productId = await ids(
    `insert into products (name, category, price) select * from unnest($1::text[], $2::text[], $3::numeric[]) returning id, name`,
    [PRODUCTS.map((p) => p.name), PRODUCTS.map((p) => p.category), PRODUCTS.map((p) => p.price)],
  );

  const recipeRows = Object.entries(RECIPES).flatMap(([product, uses]) =>
    Object.entries(uses).map(([ingredient, quantity]) => [productId[product]!, ingredientId[ingredient]!, quantity] as const),
  );
  await o.query(
    `insert into recipes (product_id, ingredient_id, quantity_per_unit) select * from unnest($1::bigint[], $2::bigint[], $3::numeric[])`,
    [recipeRows.map((r) => r[0]), recipeRows.map((r) => r[1]), recipeRows.map((r) => r[2])],
  );
  await o.query(
    `insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) select * from unnest($1::bigint[], $2::bigint[], $3::numeric[], $4::date[])`,
    [PRICES.map((p) => supplierId[p[0]]), PRICES.map((p) => ingredientId[p[1]]), PRICES.map((p) => p[2]), PRICES.map((p) => p[3])],
  );
  await o.query(`insert into festive_days (day, name, factor) values ('2026-12-24', 'Christmas Eve', 1.5), ('2026-12-25', 'Christmas Day', 1.3)`);

  // Opening stock, counted on 28 Nov.
  const stock = stockFor(o);
  for (const i of INGREDIENTS) {
    await stock.record({ ingredientId: ingredientId[i.name]!, quantity: i.opening, kind: "adjustment", occurredAt: "2026-11-28T21:00:00+08:00", expiryDate: i.expiry, note: "opening stock count" });
  }

  // 8 weeks of production (already baked: written as confirmed history, without touching today's stock) and sales.
  const history = datesBetween(DEMO.historyFrom, DEMO.historyTo);
  const baked = history.flatMap((date) => PRODUCTS.map((p) => [date, productId[p.name]!, producedOn(p.name, date)] as const));
  await o.query(
    `insert into bake_plans (bake_date, product_id, planned_quantity, actual_quantity, confirmed_by, confirmed_at)
     select d, p, q, q, 'Baker', (d::text || ' 06:30:00+08')::timestamptz from unnest($1::date[], $2::bigint[], $3::int[]) as t(d, p, q)`,
    [baked.map((b) => b[0]), baked.map((b) => b[1]), baked.map((b) => b[2])],
  );
  await salesFor(o).importPosCsv(posCsv(history));

  // Today's Bake Plan, as last night's planning left it.
  await bakePlanFor(o).set(DEMO.today, PRODUCTS.map((p) => ({ productId: productId[p.name]!, planned: demandOn(p.name, DEMO.today) + p.spare, reason: "planned last night" })));

  return { supplierId, ingredientId, productId };
}
