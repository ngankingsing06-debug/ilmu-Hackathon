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

const SKUS = [
  { fixture: "Kaya roll", name: "Baker's Choice Cake Flour 1 kg", category: "Flour", price: 7.9, cost: 5.6, pack: 12, safety: 12, opening: 72, shelf: 18, supplier: 0, expiry: "2027-04-30" },
  { fixture: "Pandan roll", name: "Mill House Cake Flour 1 kg", category: "Flour", price: 8.5, cost: 6.2, pack: 12, safety: 6, opening: 28, shelf: 12, supplier: 0, expiry: "2027-04-30" },
  { fixture: "Coffee bun", name: "Sweet Mill Caster Sugar 1 kg", category: "Sugar", price: 6.5, cost: 4.6, pack: 12, safety: 12, opening: 48, shelf: 12, supplier: 2, expiry: "2027-10-31" },
  { fixture: "Egg tart", name: "Cocoa House Dark Chocolate 500 g", category: "Chocolate", price: 21.9, cost: 16.5, pack: 8, safety: 8, opening: 48, shelf: 10, supplier: 2, expiry: "2027-06-30" },
  { fixture: "Butter croissant", name: "Dairy Segar Unsalted Butter 250 g", category: "Butter", price: 13.9, cost: 10.5, pack: 12, safety: 8, opening: 25, shelf: 8, supplier: 1, expiry: "2027-01-31" },
  { fixture: "Chocolate muffin", name: "Dairy Segar Whipping Cream 1 L", category: "Chilled dairy", price: 22.9, cost: 17.5, pack: 6, safety: 6, opening: 24, shelf: 6, supplier: 1, expiry: "2026-12-03" },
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
  return { supplierId, ingredientId, productId };
}
