// The AI Purchasing Assistant's facts from the database (ADR-0007, review 2026-12-03): the Owner's
// limits, the best recent price with where it came from, and a Supplier's reply saved as a quote,
// with what the reply did not say kept from that Supplier's last quote and marked as kept.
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
  const penang = await supplier("Penang Baking Supply");
  const dairy = await supplier("Dairy Segar");
  const bakeMart = await supplier("Bake Mart KL");
  const kilang = await supplier("Kilang Tepung Maju", true);
  const choc = (await store.catalog(OWNER).addProduct({ name: "Dark Chocolate 500 g", unit: "pcs", packSize: 1, sellingPrice: 29.9, supplierId: penang, stockStartedOn: "2026-11-01" })).stockItemId;
  const quotes = store.quotes(OWNER);
  const q = { minimumQuantity: 0, arrivesOn: "2026-12-01", validUntil: "2026-12-05" };
  await quotes.add({ ...q, supplierId: penang, ingredientId: choc, unitPrice: 21.5, deliveryFee: 15, freeDeliveryFrom: 150, quotedOn: "2026-11-29", source: "price_list" });
  await quotes.add({ ...q, supplierId: dairy, ingredientId: choc, unitPrice: 22.8, deliveryFee: 0, quotedOn: "2026-11-25", source: "price_list" });
  await quotes.add({ ...q, arrivesOn: "2026-12-03", supplierId: bakeMart, ingredientId: choc, unitPrice: 20, deliveryFee: 0, quotedOn: "2026-11-18", source: "sample" });
  // A price older than 30 days does not count as recent.
  await quotes.add({ ...q, arrivesOn: "2026-10-20", validUntil: "2026-10-25", supplierId: dairy, ingredientId: choc, unitPrice: 18, deliveryFee: 0, quotedOn: "2026-10-15", source: "price_list" });
  return { db, store, penang, dairy, bakeMart, kilang, choc };
}

describe("the assistant's limits and facts", () => {
  test("limits the Owner set: most per unit, most per order, who may be negotiated (a contract Supplier never)", async () => {
    const { store, penang, bakeMart, kilang, choc } = await shop();
    const assistant = store.assistant(OWNER);
    await assistant.setItemLimit(choc, 22);
    await assistant.setOrderLimit(600);
    await assistant.setMayNegotiate(bakeMart, false);
    await assistant.setMayNegotiate(kilang, true);

    expect(await assistant.limits({ ingredientId: choc, supplierId: penang })).toEqual({ maxUnitPrice: 22, maxOrderTotal: 600, mayNegotiate: true, why: null });
    expect((await assistant.limits({ ingredientId: choc, supplierId: bakeMart })).mayNegotiate).toBe(false);
    expect(await assistant.limits({ ingredientId: choc, supplierId: kilang })).toMatchObject({ mayNegotiate: false, why: "Kilang Tepung Maju has a contract: its price is never negotiated" });
  });

  test("no limit for an item: the assistant may not negotiate it", async () => {
    const { store, penang, choc } = await shop();
    expect(await store.assistant(OWNER).limits({ ingredientId: choc, supplierId: penang })).toMatchObject({
      maxUnitPrice: null, mayNegotiate: false, why: "Set the most you would pay per pcs for Dark Chocolate 500 g first",
    });
  });

  test("the best recent price comes with who quoted it and when: last 30 days, other Suppliers, never a sample quote", async () => {
    const { store, penang, dairy, choc } = await shop();
    // Bake Mart's RM 20.00 is a sample: a made-up price is never used against a real Supplier. Dairy's RM 19.00
    // needs 24 pcs: not the same deal as the 8 we buy.
    await store.quotes(OWNER).add({ minimumQuantity: 24, arrivesOn: "2026-12-01", validUntil: "2026-12-05", supplierId: dairy, ingredientId: choc, unitPrice: 19, deliveryFee: 0, quotedOn: "2026-11-24", source: "price_list" });
    expect(await store.assistant(OWNER).bestRecentPrice({ ingredientId: choc, excludingSupplierId: penang, quantity: 8, today: "2026-11-30" })).toEqual({
      unitPrice: 22.8, supplier: "Dairy Segar", quotedOn: "2026-11-25", source: "price_list",
    });
  });

  test("a reply is saved as a quote; what it did not say is kept from the Supplier's last quote and listed", async () => {
    const { store, penang, choc } = await shop();
    const saved = await store.assistant(OWNER).saveReply({
      supplierId: penang, ingredientId: choc, today: "2026-11-30",
      text: "Boss RM21 lowest already, can send Tuesday. Price until 5/12.",
      reading: { unitPrice: 21, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null },
    });
    expect(saved.kept).toEqual({ deliveryFee: 15, freeDeliveryFrom: 150, minimumQuantity: 0, from: "2026-11-29" });
    const result = await store.quotes(OWNER).compare({ ingredientId: choc, quantity: 8, neededBy: "2026-12-01", today: "2026-11-30" });
    expect(result.options.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({ unitPrice: 21, total: 168, source: "reply", deliveryFee: 15, freeDeliveryFrom: 150 });
  });

  test("a reply without a price or an arrival day cannot be saved: the Owner asks the Supplier", async () => {
    const { store, penang, choc } = await shop();
    await expect(store.assistant(OWNER).saveReply({
      supplierId: penang, ingredientId: choc, today: "2026-11-30", text: "Boss call me",
      reading: { unitPrice: null, arrivesOn: null, validUntil: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null },
    })).rejects.toThrow("The reply gives no unit price, no arrival day: ask Penang Baking Supply");
  });

  test("Staff can neither read nor change the limits", async () => {
    const { db, store, choc } = await shop();
    await expect(db.as(STAFF).query(`select * from agent_item_limits`)).rejects.toThrow(/permission denied/);
    await expect(db.as(STAFF).query(`select * from agent_settings`)).rejects.toThrow(/permission denied/);
    await expect(store.assistant(STAFF).setItemLimit(choc, 99)).rejects.toThrow();
  });
});
