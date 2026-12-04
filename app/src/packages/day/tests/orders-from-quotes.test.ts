// From the comparison to purchase orders (review 2026-12-03 r3, I-1): each Supplier gets the items the
// whole-order comparison gave it, at the chosen quote's price or the price agreed in a negotiation;
// a contract item goes to its Supplier at the price on record, arriving after its lead time.
import { describe, expect, test } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

async function shop() {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true, name: "Stockvia Ingredients" });
  const owner = db.as(OWNER);
  const supplier = async (name: string, contract = false, lead = 1) =>
    (await owner.query<{ id: number }>(
      `insert into suppliers (name, whatsapp, return_window_hours, is_contract, lead_days) values ($1, '60111000004', 24, $2, $3) returning id`, [name, contract, lead],
    ))[0]!.id;
  const penang = await supplier("Penang Baking Supply");
  const dairy = await supplier("Dairy Segar");
  const kilang = await supplier("Kilang Tepung Maju", true);
  const add = (name: string, supplierId: number, packSize: number) =>
    store.catalog(OWNER).addProduct({ name, unit: "pcs", packSize, sellingPrice: 10, supplierId, stockStartedOn: "2026-11-01" }).then((p) => p.stockItemId);
  const butter = await add("Unsalted Butter 250 g", dairy, 12);
  const choc = await add("Dark Chocolate 500 g", penang, 8);
  const flour = await add("Cake Flour 1 kg", kilang, 12);
  await owner.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 6.2, '2026-11-20')`, [kilang, flour]);
  const q = { minimumQuantity: 0, arrivesOn: "2026-12-01", validUntil: "2026-12-05", quotedOn: "2026-11-29", source: "price_list" as const };
  await store.quotes(OWNER).add({ ...q, supplierId: dairy, ingredientId: butter, unitPrice: 10.5, deliveryFee: 0 });
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: butter, unitPrice: 9.9, deliveryFee: 15, freeDeliveryFrom: 150 });
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: choc, unitPrice: 17.6, deliveryFee: 15, freeDeliveryFrom: 150 });
  await store.quotes(OWNER).add({ ...q, supplierId: dairy, ingredientId: choc, unitPrice: 16.8, deliveryFee: 0, arrivesOn: "2026-12-03", quotedOn: "2026-11-25" });
  await store.assistant(OWNER).setItemLimit(choc, 18);
  const { negotiation } = await store.negotiations(OWNER).open({ supplierId: penang, ingredientId: choc, quantity: 8, deliverOn: "2026-12-01", today: "2026-11-30" });
  await store.negotiations(OWNER).reply(negotiation.id, {
    text: "Boss RM17.30 lowest. Can send Tuesday. Price until 5/12.", today: "2026-11-30", at: "2026-11-30T21:20:00+08:00",
    reading: { unitPrice: 17.3, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null },
  });
  await store.negotiations(OWNER).accept(negotiation.id);
  // Cream has no quote at all: it stays with its usual Supplier at the price on record.
  const cream = await add("Whipping Cream 1 L", dairy, 6);
  await owner.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 17.5, '2026-11-20')`, [dairy, cream]);
  const lines = [
    { ingredientId: cream, quantity: 6, neededBy: "2026-12-01" },
    { ingredientId: butter, quantity: 12, neededBy: "2026-12-01" },
    { ingredientId: choc, quantity: 8, neededBy: "2026-12-01" },
    { ingredientId: flour, quantity: 24, neededBy: "2026-12-01" },
  ];
  return { store, lines };
}

describe("purchase orders from the comparison", () => {
  test("butter goes on Penang's order at RM 9.90, chocolate at the agreed RM 17.30; flour to Kilang at RM 6.20, arriving after 1 day", async () => {
    const { store, lines } = await shop();
    const { orders, contract, unquoted } = await store.orders(OWNER).fromComparison({ today: "2026-11-30", lines });
    expect(unquoted).toEqual([{ item: "Whipping Cream 1 L", supplier: "Dairy Segar", reason: "no quote yet" }]);
    expect(orders.map((o) => [o.supplier, o.deliverOn, o.total, o.lines.map((l) => [l.ingredient, l.quantity, l.unitPrice])])).toEqual([
      ["Dairy Segar", "2026-12-01", 105, [["Whipping Cream 1 L", 6, 17.5]]],
      ["Kilang Tepung Maju", "2026-12-01", 148.8, [["Cake Flour 1 kg", 24, 6.2]]],
      ["Penang Baking Supply", "2026-12-01", 257.2, [["Dark Chocolate 500 g", 8, 17.3], ["Unsalted Butter 250 g", 12, 9.9]]],
    ]);
    expect(orders.find((o) => o.supplier === "Penang Baking Supply")!.lines.find((l) => l.ingredient === "Dark Chocolate 500 g")!.explanation)
      .toBe("8 × RM 17.30, agreed today (first offer RM 17.60)");
    expect(contract).toEqual([{ item: "Cake Flour 1 kg", supplier: "Kilang Tepung Maju", quantity: 24, unitPrice: 6.2, arrivesOn: "2026-12-01" }]);
  });

  test("they are drafts that replace earlier drafts; confirming and marking sent work as for any order", async () => {
    const { store, lines } = await shop();
    const desk = store.orders(OWNER);
    await desk.fromComparison({ today: "2026-11-30", lines });
    const { orders } = await desk.fromComparison({ today: "2026-11-30", lines });
    expect((await desk.list({ status: "draft" })).map((o) => o.id).sort()).toEqual(orders.map((o) => o.id).sort());
    const penang = orders.find((o) => o.supplier === "Penang Baking Supply")!;
    await desk.confirm(penang.id, { at: "2026-11-30T21:25:00+08:00" });
    await desk.markSent(penang.id, { at: "2026-11-30T21:26:00+08:00" });
    expect((await desk.list({ status: "sent" })).map((o) => o.supplier)).toEqual(["Penang Baking Supply"]);
  });

  test("the order message confirms the agreed price; the old price request is not made for an item being negotiated", async () => {
    const { store, lines } = await shop();
    await store.orders(OWNER).fromComparison({ today: "2026-11-30", lines });
    const messages = await store.agent(OWNER).orderMessages({ today: "2026-11-30" });
    const penang = messages.find((m) => m.supplier === "Penang Baking Supply")!;
    expect(penang.text).toContain("As agreed today: Dark Chocolate 500 g at RM 17.30 each.");
    expect(messages.find((m) => m.supplier === "Kilang Tepung Maju")!.text).not.toContain("As agreed");
    const requests = await store.agent(OWNER).negotiationMessages({ today: "2026-11-30" });
    expect(requests.filter((r) => r.supplier === "Penang Baking Supply" && r.ingredient === "Dark Chocolate 500 g")).toEqual([]);
  });
});
