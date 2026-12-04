import { OWNER, type Db } from "../../db/index.js";
import { DEMO, type DemoBakeryIds } from "../../demo-bakery/index.js";
import { datesBetween, posCsv, producedOn } from "../../demo-bakery/sales-fixture.js";
import { salesFor } from "../../sales/index.js";
import { stockFor } from "../../stock/index.js";
import type { DemoDelivery } from "./demo-deliveries.js";

export const RETAIL_NAME = "Stockvia Ingredients";

const SUPPLIERS = [
  { name: "Kilang Tepung Maju", contact: "60111000001", contract: true, window: 48 },
  { name: "Dairy Segar", contact: "60111000002", contract: false, window: 24 },
  { name: "Penang Baking Supply", contact: "60111000004", contract: false, window: 48 },
] as const;

// Opening stock is this morning's count; today's sample POS export (Today → "Use the sample shop's
// export") sells 56 · 30 · 40 · 45 · 25 · 20 of them, which leaves the evening the demo tells
// (review 2026-12-04 r2, N4): butter 12, chocolate 8, sugar 12, cream 6 and Mill House flour 24 to buy.
const SKUS = [
  { fixture: "Kaya roll", name: "Baker's Choice Cake Flour 1 kg", category: "Flour", price: 7.9, cost: 5.6, pack: 12, safety: 12, opening: 116, shelf: 18, supplier: 0, expiry: "2027-04-30" },
  { fixture: "Pandan roll", name: "Mill House Cake Flour 1 kg", category: "Flour", price: 8.5, cost: 6.2, pack: 12, safety: 6, opening: 58, shelf: 12, supplier: 0, expiry: "2027-04-30" },
  { fixture: "Coffee bun", name: "Sweet Mill Caster Sugar 1 kg", category: "Sugar", price: 6.5, cost: 4.6, pack: 12, safety: 12, opening: 87, shelf: 12, supplier: 2, expiry: "2027-10-31" },
  { fixture: "Egg tart", name: "Cocoa House Dark Chocolate 500 g", category: "Chocolate", price: 21.9, cost: 16.5, pack: 8, safety: 8, opening: 92, shelf: 10, supplier: 2, expiry: "2027-06-30" },
  { fixture: "Butter croissant", name: "Dairy Segar Unsalted Butter 250 g", category: "Butter", price: 13.9, cost: 10.5, pack: 12, safety: 8, opening: 49, shelf: 8, supplier: 1, expiry: "2027-01-31" },
  { fixture: "Chocolate muffin", name: "Dairy Segar Whipping Cream 1 L", category: "Chilled dairy", price: 22.9, cost: 17.5, pack: 6, safety: 6, opening: 44, shelf: 6, supplier: 1, expiry: "2026-12-03" },
] as const;

const CATALOG_DETAILS: Record<string, { brand: string; packaging: string; variant: string }> = Object.fromEntries(SKUS.map((sku, index) => [sku.name, [
  { brand: "Baker's Choice", packaging: "1 kg", variant: "Cake flour" },
  { brand: "Mill House", packaging: "1 kg", variant: "Cake flour" },
  { brand: "Sweet Mill", packaging: "1 kg", variant: "Caster sugar" },
  { brand: "Cocoa House", packaging: "500 g", variant: "Dark chocolate" },
  { brand: "Dairy Segar", packaging: "250 g", variant: "Unsalted butter" },
  { brand: "Dairy Segar", packaging: "1 L", variant: "Whipping cream" },
][index]!]));

export const retailCatalog = (name: string) => CATALOG_DETAILS[name] ?? { brand: "", packaging: "", variant: "" };

const flour = SKUS[0];
const cream = SKUS[5];
const noPhotos = { invoice: [], goods: [], labels: {} };
export const RETAIL_DELIVERIES: DemoDelivery[] = [
  { key: "tepung-maju", supplier: SUPPLIERS[0].name, items: [{ ingredient: flour.name, ordered: 24 }], samples: noPhotos },
  { key: "dairy-segar", supplier: SUPPLIERS[1].name, items: [{ ingredient: cream.name, ordered: 12 }], samples: noPhotos },
];
export const RETAIL_SHELF = SKUS.map(({ name, shelf }) => ({ product: name, planned: shelf }));

function retailCsv(dates: string[]): string {
  return posCsv(dates, ({ product }) => {
    const sku = SKUS.find((item) => item.fixture === product)!;
    return { product: sku.name, unitPrice: sku.price };
  });
}

export const retailPosCsvForToday = () => retailCsv([DEMO.today]);

export async function seedRetailDemo(db: Db): Promise<DemoBakeryIds> {
  const owner = db.as(OWNER);
  const supplierId: Record<string, number> = {};
  const ingredientId: Record<string, number> = {};
  const productId: Record<string, number> = {};
  for (const supplier of SUPPLIERS) {
    const [row] = await owner.query<{ id: number }>(
      `insert into suppliers (name, whatsapp, is_contract, return_window_hours) values ($1, $2, $3, $4) returning id`,
      [supplier.name, supplier.contact, supplier.contract, supplier.window],
    );
    supplierId[supplier.name] = row!.id;
  }
  const stock = stockFor(owner);
  for (const sku of SKUS) {
    const supplier = supplierId[SUPPLIERS[sku.supplier].name];
    const [item] = await owner.query<{ id: number }>(
      `insert into ingredients (name, unit, pack_size, buffer_quantity, default_supplier_id)
       values ($1, 'pcs', $2, $3, $4) returning id`, [sku.name, sku.pack, sku.safety, supplier],
    );
    const [product] = await owner.query<{ id: number }>(
      `insert into products (name, category, price, stock_item_id, stock_started_on)
       values ($1, $2, $3, $4, $5) returning id`, [sku.name, sku.category, sku.price, item!.id, DEMO.today],
    );
    ingredientId[sku.name] = item!.id;
    productId[sku.name] = product!.id;
    await owner.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, '2026-11-20')`,
      [supplier, item!.id, sku.cost]);
    await stock.record({ ingredientId: item!.id, quantity: sku.opening, kind: "adjustment", occurredAt: `${DEMO.today}T00:00:00+08:00`, expiryDate: sku.expiry, note: "Opening stock count" });
  }
  await owner.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 9.9, '2026-11-22')`,
    [supplierId[SUPPLIERS[2].name], ingredientId[SKUS[4].name]]);
  const history = datesBetween(DEMO.historyFrom, DEMO.historyTo);
  const counts = history.flatMap((date) => SKUS.map((sku) => ({ date, id: productId[sku.name], count: producedOn(sku.fixture, date) })));
  await owner.query(`insert into retail_availability (product_id, day, available)
      select * from unnest($1::bigint[], $2::date[], $3::int[])`,
    [counts.map((c) => c.id), counts.map((c) => c.date), counts.map((c) => c.count)]);
  await salesFor(owner).importPosCsv(retailCsv(history));
  await seedRetailQuotes(owner, supplierId, ingredientId);
  return { supplierId, ingredientId, productId };
}

/**
 * The AI Purchasing Assistant's demo (grilling-log Q39): price lists from the three Suppliers, two
 * clearly marked sample quotes from a fourth (Bake Mart KL, never negotiated), lead times, the
 * Owner's limits, and the one Supplier reply the sample reader knows. Dates are DEMO.today's.
 */
async function seedRetailQuotes(owner: ReturnType<Db["as"]>, supplierId: Record<string, number>, ingredientId: Record<string, number>) {
  const [bakeMart] = await owner.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, is_contract, return_window_hours, lead_days) values ('Bake Mart KL', '60111000005', false, 24, 3) returning id`,
  );
  supplierId["Bake Mart KL"] = bakeMart!.id;
  await owner.query(`update suppliers set lead_days = 1 where id = any($1::bigint[])`, [SUPPLIERS.map((s) => supplierId[s.name])]);
  await owner.query(`insert into agent_supplier_rules (supplier_id, may_negotiate) values ($1, false)`, [bakeMart!.id]);
  const dairy = supplierId[SUPPLIERS[1].name]!;
  const penang = supplierId[SUPPLIERS[2].name]!;
  const butter = ingredientId[SKUS[4].name]!;
  const choc = ingredientId[SKUS[3].name]!;
  const sugar = ingredientId[SKUS[2].name]!;
  const penangTerms = { fee: 15, free: 150 };
  const quotes: [number, number, number, number | null, number | null, number, string, string, string, string][] = [
    // supplier, item, unit price, delivery fee, free from, minimum, quoted on, arrives on, valid until, source
    [dairy, butter, 10.5, 0, null, 0, "2026-11-25", DEMO.tomorrow, "2026-12-06", "price_list"],
    [penang, butter, 9.9, penangTerms.fee, penangTerms.free, 0, "2026-11-29", DEMO.tomorrow, "2026-12-05", "price_list"],
    [bakeMart!.id, butter, 9.2, 0, null, 24, "2026-11-18", "2026-12-03", "2026-12-04", "sample"],
    [penang, choc, 17.6, penangTerms.fee, penangTerms.free, 0, "2026-11-29", DEMO.tomorrow, "2026-12-05", "price_list"],
    [dairy, choc, 16.8, 0, null, 0, "2026-11-25", "2026-12-03", "2026-12-06", "price_list"],
    [penang, sugar, 4.6, penangTerms.fee, penangTerms.free, 0, "2026-11-29", DEMO.tomorrow, "2026-12-05", "price_list"],
    [bakeMart!.id, sugar, 4.4, 0, null, 0, "2026-11-18", "2026-12-03", "2026-12-04", "sample"],
  ];
  for (const [s, i, price, fee, free, minimum, quotedOn, arrivesOn, validUntil, source] of quotes) {
    await owner.query(
      `insert into supplier_quotes (supplier_id, ingredient_id, unit_price, delivery_fee, free_delivery_from, minimum_quantity, quoted_on, arrives_on, valid_until, source)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [s, i, price, fee, free, minimum, quotedOn, arrivesOn, validUntil, source],
    );
  }
  // Limits below the selling price (chocolate sells at RM 21.90); flour is on contract, never negotiated.
  for (const [i, max] of [[choc, 18], [butter, 11], [sugar, 5]] as const) {
    await owner.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, $2)`, [i, max]);
  }
  await owner.query(`update agent_settings set max_order_total = 600 where id = 1`);
}

/** The demo's Supplier reply (to the chocolate counter-offer) and the answer a model gives for it. */
export const RETAIL_REPLY = "Boss RM17.30 lowest, cocoa price naik. Can send Tuesday. Price until 5/12.";
/**
 * Other replies to the same counter-offer, offered as "Try another reply" (review r4, B4): dearer than
 * their first offer, no price at all, and a lower price that arrives after it is needed.
 */
export const RETAIL_OTHER_REPLIES = ["RM17.90 boss. Can send Tuesday.", "Sorry boss, call me tomorrow.", "RM17.30 ok, can send Thursday."] as const;
/**
 * Quotes the demo's Suppliers send when asked (Quotes → "Ask … for a quote" → "Paste their quote"):
 * Penang quotes the cream nobody quoted, so it can ride on Penang's order.
 */
export const RETAIL_QUOTE_SAMPLES = [
  { item: "Dairy Segar Whipping Cream 1 L", supplier: "Penang Baking Supply", text: "Cream 1L RM16.90 each. Delivery RM15, free above RM150. Can send Tuesday. Price until 4/12." },
] as const;
export const RETAIL_REPLY_SAMPLES: Record<string, string> = {
  [RETAIL_QUOTE_SAMPLES[0].text]: JSON.stringify({
    unitPrice: { value: 16.9, evidence: "RM16.90 each" },
    quantity: { value: null, evidence: null },
    deliveryFee: { value: 15, evidence: "Delivery RM15" },
    freeDeliveryFrom: { value: 150, evidence: "free above RM150" },
    minimumQuantity: { value: null, evidence: null },
    arrivesOn: { value: DEMO.tomorrow, evidence: "Can send Tuesday" },
    validUntil: { value: "2026-12-04", evidence: "until 4/12" },
  }),
  [RETAIL_REPLY]: JSON.stringify({
    unitPrice: { value: 17.3, evidence: "RM17.30 lowest" },
    quantity: { value: null, evidence: null },
    deliveryFee: { value: null, evidence: null },
    freeDeliveryFrom: { value: null, evidence: null },
    minimumQuantity: { value: null, evidence: null },
    arrivesOn: { value: DEMO.tomorrow, evidence: "Can send Tuesday" },
    validUntil: { value: "2026-12-05", evidence: "until 5/12" },
  }),
  // The Examples' other replies (review r4, B4): each is handed to the Owner for its own reason.
  [RETAIL_OTHER_REPLIES[0]]: JSON.stringify({
    unitPrice: { value: 17.9, evidence: "RM17.90" },
    quantity: { value: null, evidence: null },
    deliveryFee: { value: null, evidence: null },
    freeDeliveryFrom: { value: null, evidence: null },
    minimumQuantity: { value: null, evidence: null },
    arrivesOn: { value: DEMO.tomorrow, evidence: "Can send Tuesday" },
    validUntil: { value: null, evidence: null },
  }),
  [RETAIL_OTHER_REPLIES[1]]: JSON.stringify({
    unitPrice: { value: null, evidence: null },
    quantity: { value: null, evidence: null },
    deliveryFee: { value: null, evidence: null },
    freeDeliveryFrom: { value: null, evidence: null },
    minimumQuantity: { value: null, evidence: null },
    arrivesOn: { value: null, evidence: null },
    validUntil: { value: null, evidence: null },
  }),
  [RETAIL_OTHER_REPLIES[2]]: JSON.stringify({
    unitPrice: { value: 17.3, evidence: "RM17.30 ok" },
    quantity: { value: null, evidence: null },
    deliveryFee: { value: null, evidence: null },
    freeDeliveryFrom: { value: null, evidence: null },
    minimumQuantity: { value: null, evidence: null },
    arrivesOn: { value: "2026-12-03", evidence: "can send Thursday" },
    validUntil: { value: null, evidence: null },
  }),
};
