// AI Purchasing Assistant (grilling-log Q39): Supplier quotes kept per item and compared on what
// the Owner really pays. Seams S1 (through openBakery) and S3 (Staff are refused by the database).
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

async function shop() {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true });
  const supplier = async (name: string, contract = false) =>
    (await db.as(OWNER).query<{ id: number }>(
      `insert into suppliers (name, whatsapp, return_window_hours, is_contract) values ($1, '60123456789', 24, $2) returning id`, [name, contract],
    ))[0]!.id;
  const dairy = await supplier("Dairy Segar");
  const penang = await supplier("Penang Baking Supply");
  const butter = await store.catalog(OWNER).addProduct({ name: "Unsalted Butter 250 g", unit: "pcs", packSize: 12, sellingPrice: 13.9, supplierId: dairy, stockStartedOn: "2026-11-01" });
  return { db, store, dairy, penang, butter: butter.stockItemId };
}

const base = { minimumQuantity: 0, arrivesOn: "2026-12-01", validUntil: "2026-12-06", quotedOn: "2026-11-29" };

describe("Supplier quotes", () => {
  test("the latest quote from each Supplier is compared on the total, delivery fee included", async () => {
    const { store, dairy, penang, butter } = await shop();
    const quotes = store.quotes(OWNER);
    await quotes.add({ ...base, supplierId: dairy, ingredientId: butter, unitPrice: 10.5, deliveryFee: 0, source: "price_list" });
    // An older Penang quote is replaced by its newer one.
    await quotes.add({ ...base, quotedOn: "2026-11-20", supplierId: penang, ingredientId: butter, unitPrice: 11, deliveryFee: 0, source: "sample" });
    await quotes.add({ ...base, supplierId: penang, ingredientId: butter, unitPrice: 9.9, deliveryFee: 15, source: "reply", replyText: "RM9.90 per pcs, delivery RM15" });

    const result = await quotes.compare({ ingredientId: butter, quantity: 12, neededBy: "2026-12-01", today: "2026-11-30" });
    expect(result.item).toBe("Unsalted Butter 250 g");
    expect(result.contract).toBe(false);
    expect(result.options.map((o) => [o.supplier, o.total, o.source])).toEqual([
      ["Dairy Segar", 126, "price_list"],
      ["Penang Baking Supply", 133.8, "reply"],
    ]);
    expect(result.reason).toBe("Dairy Segar: RM 126.00 for 12 pcs, arriving 1 Dec, RM 7.80 less than Penang Baking Supply (RM 133.80).");
  });

  test("an item whose Supplier has a contract is not compared", async () => {
    const { db, store, butter } = await shop();
    await db.as(OWNER).query(`update suppliers set is_contract = true where name = 'Dairy Segar'`);
    expect((await store.quotes(OWNER).compare({ ingredientId: butter, quantity: 12, neededBy: "2026-12-01", today: "2026-11-30" })).contract).toBe(true);
  });

  test("a quote without a sensible price or dates is refused", async () => {
    const { store, dairy, butter } = await shop();
    const quotes = store.quotes(OWNER);
    await expect(quotes.add({ ...base, supplierId: dairy, ingredientId: butter, unitPrice: 0, deliveryFee: 0, source: "price_list" })).rejects.toThrow();
    await expect(quotes.add({ ...base, validUntil: "2026-11-01", supplierId: dairy, ingredientId: butter, unitPrice: 10, deliveryFee: 0, source: "price_list" })).rejects.toThrow();
    // A reply keeps the Supplier's words it was read from.
    await expect(quotes.add({ ...base, supplierId: dairy, ingredientId: butter, unitPrice: 10, deliveryFee: 0, source: "reply" })).rejects.toThrow();
  });

  test("Staff never see or add buying prices", async () => {
    const { db, store, dairy, butter } = await shop();
    // Refused by the database itself, not only by this module.
    await expect(db.as(STAFF).query(`select unit_price from supplier_quotes`)).rejects.toThrow(/permission denied/);
    await store.quotes(OWNER).add({ ...base, supplierId: dairy, ingredientId: butter, unitPrice: 10.5, deliveryFee: 0, source: "price_list" });
    await expect(store.quotes(STAFF).compare({ ingredientId: butter, quantity: 12, neededBy: "2026-12-01", today: "2026-11-30" })).rejects.toThrow();
    await expect(store.quotes(STAFF).add({ ...base, supplierId: dairy, ingredientId: butter, unitPrice: 1, deliveryFee: 0, source: "price_list" })).rejects.toThrow();
  });

  test("the whole order from the database: latest quotes, the price last paid, the Owner's order limit; contract items apart", async () => {
    const { db, store, dairy, penang, butter } = await shop();
    const owner = db.as(OWNER);
    const kilang = (await owner.query<{ id: number }>(
      `insert into suppliers (name, whatsapp, return_window_hours, is_contract) values ('Kilang Tepung Maju', '60123456789', 24, true) returning id`,
    ))[0]!.id;
    const choc = (await store.catalog(OWNER).addProduct({ name: "Dark Chocolate 500 g", unit: "pcs", packSize: 8, sellingPrice: 21.9, supplierId: penang, stockStartedOn: "2026-11-01" })).stockItemId;
    const flour = (await store.catalog(OWNER).addProduct({ name: "Cake Flour 1 kg", unit: "pcs", packSize: 12, sellingPrice: 8.5, supplierId: kilang, stockStartedOn: "2026-11-01" })).stockItemId;
    await owner.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 10.5, '2026-11-20'), ($3, $4, 16.5, '2026-11-20'), ($3, $2, 9.9, '2026-11-22')`, [dairy, butter, penang, choc]);
    // Penang's newer RM 9.90 for butter is another Supplier's quote, not what the shop pays its usual Supplier: ignored.
    const q = { minimumQuantity: 0, arrivesOn: "2026-12-01", validUntil: "2026-12-05", quotedOn: "2026-11-29", source: "price_list" as const };
    const quotes = store.quotes(OWNER);
    await quotes.add({ ...q, supplierId: dairy, ingredientId: butter, unitPrice: 10.5, deliveryFee: 0 });
    await quotes.add({ ...q, supplierId: penang, ingredientId: butter, unitPrice: 9.9, deliveryFee: 15, freeDeliveryFrom: 150 });
    await quotes.add({ ...q, supplierId: penang, ingredientId: choc, unitPrice: 17.6, deliveryFee: 15, freeDeliveryFrom: 150 });
    await store.assistant(OWNER).setOrderLimit(600);

    const result = await quotes.compareOrder({
      today: "2026-11-30",
      lines: [{ ingredientId: butter, quantity: 12, neededBy: "2026-12-01" }, { ingredientId: choc, quantity: 8, neededBy: "2026-12-01" }, { ingredientId: flour, quantity: 24, neededBy: "2026-12-01" }],
    });
    // Penang: 118.80 + 140.80 = 259.60, free delivery. Each item's own best: butter Dairy RM 126.00, and chocolate
    // alone at Penang RM 140.80 + RM 15.00 delivery = RM 155.80; together RM 281.80, so RM 22.20 less.
    expect(result.orders.map((o) => [o.supplier, o.total, o.freeDelivery, o.overLimit])).toEqual([["Penang Baking Supply", 259.6, true, false]]);
    expect(result.savedByCombining).toBe(22.2);
    // No price on record for the flour here; Kilang delivers after its lead time (1 day by default).
    expect(result.contract).toEqual([{ item: "Cake Flour 1 kg", supplier: "Kilang Tepung Maju", quantity: 24, unitPrice: null, arrivesOn: "2026-12-01" }]);
    expect(result.versusLastPaid.items.map((i) => [i.item, i.lastPaid, i.lastSupplier, i.paidOn, i.saved])).toEqual([
      ["Unsalted Butter 250 g", 10.5, "Dairy Segar", "2026-11-20", 7.2],
      ["Dark Chocolate 500 g", 16.5, "Penang Baking Supply", "2026-11-20", -8.8],
    ]);
  });
});
