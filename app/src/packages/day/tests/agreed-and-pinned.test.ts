// The whole-order comparison and its purchase orders agree on every price (review 2026-12-04 r1, B2):
// a price agreed in a negotiation is that Supplier's price for the item and delivery day, even when its
// price list is cheaper or the Owner agreed above the limit. And the Owner may pin an item to a Supplier
// (review r1, item 5): the comparison then buys it there, with that Supplier's delivery fee.
import { describe, expect, test } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

const today = "2026-11-30";
const tomorrow = "2026-12-01";

async function shop() {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true, name: "Stockvia Ingredients" });
  const owner = db.as(OWNER);
  const supplier = async (name: string) =>
    (await owner.query<{ id: number }>(
      `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ($1, '60111000004', 24, 1) returning id`, [name],
    ))[0]!.id;
  const penang = await supplier("Penang Baking Supply");
  const dairy = await supplier("Dairy Segar");
  const add = (name: string, supplierId: number) =>
    store.catalog(OWNER).addProduct({ name, unit: "pcs", packSize: 1, sellingPrice: 30, supplierId, stockStartedOn: "2026-11-01" }).then((p) => p.stockItemId);
  const butter = await add("Unsalted Butter 250 g", dairy);
  const choc = await add("Dark Chocolate 500 g", penang);
  const q = { minimumQuantity: 0, arrivesOn: tomorrow, validUntil: "2026-12-05", quotedOn: "2026-11-29", source: "price_list" as const };
  await store.quotes(OWNER).add({ ...q, supplierId: dairy, ingredientId: butter, unitPrice: 10.5, deliveryFee: 0 });
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: butter, unitPrice: 9.9, deliveryFee: 15, freeDeliveryFrom: 150 });
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: choc, unitPrice: 17.6, deliveryFee: 15, freeDeliveryFrom: 150 });
  await store.quotes(OWNER).add({ ...q, supplierId: dairy, ingredientId: choc, unitPrice: 16.8, deliveryFee: 0, arrivesOn: "2026-12-03", quotedOn: "2026-11-25" });
  await store.assistant(OWNER).setItemLimit(choc, 18);
  const lines = [
    { ingredientId: butter, quantity: 12, neededBy: tomorrow },
    { ingredientId: choc, quantity: 8, neededBy: tomorrow },
  ];
  return { store, lines, penang, dairy, butter, choc, db };
}

describe("an agreed price is the Supplier's price in the comparison", () => {
  test("the Owner agreed RM 17.90 (over their first offer): compareOrder and the orders both use RM 17.90", async () => {
    const { store, lines, penang, choc } = await shop();
    const { negotiation } = await store.negotiations(OWNER).open({ supplierId: penang, ingredientId: choc, quantity: 8, deliverOn: tomorrow, today });
    await store.negotiations(OWNER).reply(negotiation.id, {
      text: "RM17.90 boss. Can send Tuesday.", today, at: "2026-11-30T21:20:00+08:00",
      reading: { unitPrice: 17.9, arrivesOn: tomorrow, validUntil: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null },
    });
    await store.negotiations(OWNER).agreeAsOwner(negotiation.id);

    const c = await store.quotes(OWNER).compareOrder({ today, lines });
    const penangOrder = c.orders.find((o) => o.supplier === "Penang Baking Supply")!;
    expect(penangOrder.lines.find((l) => l.item === "Dark Chocolate 500 g")!.unitPrice).toBe(17.9);
    expect(penangOrder.total).toBe(Math.round((12 * 9.9 + 8 * 17.9) * 100) / 100);
    const { orders } = await store.orders(OWNER).fromComparison({ today, lines });
    expect(orders.find((o) => o.supplier === "Penang Baking Supply")!.total).toBe(penangOrder.total);
  });

  test("an agreed price above the item limit still counts (the Owner agreed it)", async () => {
    const { store, lines, penang, choc } = await shop();
    const { negotiation } = await store.negotiations(OWNER).open({ supplierId: penang, ingredientId: choc, quantity: 8, deliverOn: tomorrow, today });
    await store.negotiations(OWNER).reply(negotiation.id, {
      text: "RM18.40 boss. Can send Tuesday.", today, at: "2026-11-30T21:20:00+08:00",
      reading: { unitPrice: 18.4, arrivesOn: tomorrow, validUntil: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null },
    });
    await store.negotiations(OWNER).agreeAsOwner(negotiation.id);
    const c = await store.quotes(OWNER).compareOrder({ today, lines });
    expect(c.orders.flatMap((o) => o.lines).find((l) => l.item === "Dark Chocolate 500 g")!.unitPrice).toBe(18.4);
  });
});

describe("an item pinned to a Supplier", () => {
  test("butter pinned to Dairy Segar: bought there, and Penang's order falls under free delivery and pays its fee", async () => {
    const { store, lines, dairy, butter } = await shop();
    const pinned = lines.map((l) => (l.ingredientId === butter ? { ...l, supplierId: dairy } : l));
    const c = await store.quotes(OWNER).compareOrder({ today, lines: pinned });
    expect(c.orders.map((o) => [o.supplier, o.total, o.deliveryFee])).toEqual([
      ["Dairy Segar", 126, 0],
      ["Penang Baking Supply", 155.8, 15],
    ]);
    const { orders } = await store.orders(OWNER).fromComparison({ today, lines: pinned });
    expect(orders.map((o) => [o.supplier, o.total])).toEqual([["Dairy Segar", 126], ["Penang Baking Supply", 155.8]]);
  });
});

describe("review 2026-12-04 r2: the comparison and the messages only state what was agreed", () => {
  async function replied(store: Awaited<ReturnType<typeof shop>>["store"], penang: number, choc: number, price: number) {
    const { negotiation } = await store.negotiations(OWNER).open({ supplierId: penang, ingredientId: choc, quantity: 8, deliverOn: tomorrow, today });
    await store.negotiations(OWNER).markSent(negotiation.id, "2026-11-30T20:41:00+08:00");
    return store.negotiations(OWNER).reply(negotiation.id, {
      text: `RM${price} boss. Can send Tuesday.`, today, at: "2026-11-30T21:20:00+08:00",
      reading: { unitPrice: price, arrivesOn: tomorrow, validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null },
    });
  }
  const chocPrice = async (store: Awaited<ReturnType<typeof shop>>["store"], lines: Awaited<ReturnType<typeof shop>>["lines"]) =>
    (await store.quotes(OWNER).compareOrder({ today, lines })).orders.flatMap((o) => o.lines).find((l) => l.item === "Dark Chocolate 500 g")!.unitPrice;

  test("after Close: no deal, the reply's price is not used: the price list's RM 17.60 stands (N3b)", async () => {
    const { store, lines, penang, choc } = await shop();
    const n = await replied(store, penang, choc, 17.3);
    expect(n.status).toBe("ready");
    await store.negotiations(OWNER).close(n.id, "No deal");
    expect(await chocPrice(store, lines)).toBe(17.6);
  });

  test("after Decide myself, the reply's price is not used either; agreeing to it as the Owner brings it back (N3b)", async () => {
    const { store, lines, penang, choc } = await shop();
    const n = await replied(store, penang, choc, 17.3);
    await store.negotiations(OWNER).decideMyself(n.id);
    expect(await chocPrice(store, lines)).toBe(17.6);
    await store.negotiations(OWNER).agreeAsOwner(n.id);
    expect(await chocPrice(store, lines)).toBe(17.3);
  });

  test("an order message confirms an agreed price only on a line that carries it (N3a)", async () => {
    const { store, lines, penang, choc } = await shop();
    // The Buy step's drafts (prices on record), not the comparison's.
    await store.orders(OWNER).fromComparison({ today, lines });
    const n = await replied(store, penang, choc, 17.3);
    await store.negotiations(OWNER).accept(n.id);
    // The drafts still carry RM 17.60: no "As agreed" sentence.
    expect((await store.agent(OWNER).orderMessages({ today })).find((m) => m.supplier === "Penang Baking Supply")!.text).not.toContain("As agreed");
    await store.orders(OWNER).fromComparison({ today, lines });
    expect((await store.agent(OWNER).orderMessages({ today })).find((m) => m.supplier === "Penang Baking Supply")!.text).toContain("Dark Chocolate 500 g at RM 17.30 each");
  });

  test("an item pinned to a Supplier is ordered there even over the item limit (the Owner chose it)", async () => {
    const { store, lines, penang, choc } = await shop();
    await store.assistant(OWNER).setItemLimit(choc, 17);
    const c = await store.quotes(OWNER).compareOrder({ today, lines });
    expect(c.unassigned.map((u) => u.item)).toEqual(["Dark Chocolate 500 g"]);
    const pinned = lines.map((l) => (l.ingredientId === choc ? { ...l, supplierId: penang } : l));
    expect(await chocPrice(store, pinned)).toBe(17.6);
  });

  test("a withdrawn quote no longer counts", async () => {
    const { store, lines, penang, choc } = await shop();
    const id = await store.quotes(OWNER).add({ supplierId: penang, ingredientId: choc, unitPrice: 15, deliveryFee: 0, minimumQuantity: 8, quotedOn: today, arrivesOn: tomorrow, validUntil: today, source: "reply", replyText: "deal" });
    expect(await chocPrice(store, lines)).toBe(15);
    await store.quotes(OWNER).withdraw([id]);
    expect(await chocPrice(store, lines)).toBe(17.6);
  });
});

describe("the usual Supplier's price on record (review r3, I3)", () => {
  test("a quote dearer than the price on record does not take the item away from its usual Supplier", async () => {
    const { store, lines, penang, dairy, db } = await shop();
    const cream = await store.catalog(OWNER).addProduct({ name: "Whipping Cream 1 L", unit: "pcs", packSize: 1, sellingPrice: 30, supplierId: dairy, stockStartedOn: "2026-11-01" }).then((p) => p.stockItemId);
    await store.quotes(OWNER).add({ supplierId: penang, ingredientId: cream, unitPrice: 18, deliveryFee: 0, minimumQuantity: 0, quotedOn: today, arrivesOn: tomorrow, validUntil: "2026-12-05", source: "price_list" });
    const withCream = [...lines, { ingredientId: cream, quantity: 6, neededBy: tomorrow }];
    // No price on record yet: Penang's quote is the only price there is.
    expect((await store.quotes(OWNER).compareOrder({ today, lines: withCream })).orders.flatMap((o) => o.lines).map((l) => l.item)).toContain("Whipping Cream 1 L");
    await db.as(OWNER).query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 17.5, '2026-11-20')`, [dairy, cream]);
    const c = await store.quotes(OWNER).compareOrder({ today, lines: withCream });
    expect(c.orders.flatMap((o) => o.lines).map((l) => l.item)).not.toContain("Whipping Cream 1 L");
    expect(c.unassigned).toContainEqual(expect.objectContaining({ item: "Whipping Cream 1 L", onRecord: true }));
    const { orders, unquoted } = await store.orders(OWNER).fromComparison({ today, lines: withCream });
    expect(unquoted).toContainEqual(expect.objectContaining({ item: "Whipping Cream 1 L", supplier: "Dairy Segar" }));
    expect(orders.find((o) => o.supplier === "Dairy Segar")!.lines.find((l) => l.ingredient === "Whipping Cream 1 L")!.unitPrice).toBe(17.5);
    // A cheaper quote does win.
    await store.quotes(OWNER).add({ supplierId: penang, ingredientId: cream, unitPrice: 16.9, deliveryFee: 0, minimumQuantity: 0, quotedOn: today, arrivesOn: tomorrow, validUntil: "2026-12-05", source: "price_list" });
    expect((await store.quotes(OWNER).compareOrder({ today, lines: withCream })).orders.flatMap((o) => o.lines).map((l) => l.item)).toContain("Whipping Cream 1 L");
  });
});
