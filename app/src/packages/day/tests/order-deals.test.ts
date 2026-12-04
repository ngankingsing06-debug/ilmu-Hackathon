// Whole-order deals and the Owner's chosen Suppliers, kept in the database (review 2026-12-04 r3, I5, I7,
// item 9): a deal is an order-level discount, so every line keeps the Supplier's own price and the order
// comes to exactly the agreed total; it holds only for the order it was made for.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

const today = "2026-11-30";
const tomorrow = "2026-12-01";

async function shop() {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true, name: "Stockvia Ingredients" });
  const owner = db.as(OWNER);
  const supplier = async (name: string) =>
    (await owner.query<{ id: number }>(`insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ($1, '60111000004', 24, 1) returning id`, [name]))[0]!.id;
  const penang = await supplier("Penang Baking Supply");
  const dairy = await supplier("Dairy Segar");
  const add = (name: string, supplierId: number) =>
    store.catalog(OWNER).addProduct({ name, unit: "pcs", packSize: 1, sellingPrice: 30, supplierId, stockStartedOn: "2026-11-01" }).then((p) => p.stockItemId);
  const butter = await add("Unsalted Butter 250 g", dairy);
  const choc = await add("Dark Chocolate 500 g", penang);
  const sugar = await add("Caster Sugar 1 kg", penang);
  const q = { minimumQuantity: 0, arrivesOn: tomorrow, validUntil: "2026-12-05", quotedOn: "2026-11-29", source: "price_list" as const };
  await store.quotes(OWNER).add({ ...q, supplierId: dairy, ingredientId: butter, unitPrice: 10.5, deliveryFee: 0 });
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: butter, unitPrice: 9.9, deliveryFee: 15, freeDeliveryFrom: 150 });
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: choc, unitPrice: 17.6, deliveryFee: 15, freeDeliveryFrom: 150 });
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: sugar, unitPrice: 4.6, deliveryFee: 15, freeDeliveryFrom: 150 });
  const lines = [
    { ingredientId: butter, quantity: 12, neededBy: tomorrow },
    { ingredientId: choc, quantity: 8, neededBy: tomorrow },
    { ingredientId: sugar, quantity: 12, neededBy: tomorrow },
  ];
  return { db, store, lines, penang, dairy, butter, choc, sugar };
}

describe("a whole-order deal", () => {
  test("is kept with its order and makes the purchase order exactly the agreed total, every line at the Supplier's price", async () => {
    const { store, lines, penang, butter, choc, sugar } = await shop();
    const deals = store.deals(OWNER);
    const id = await deals.draft({ supplierId: penang, deliverOn: tomorrow, kind: "discount", text: "Could you offer a discount?", askedTotal: 314.8,
      lines: [{ ingredientId: butter, quantity: 12 }, { ingredientId: choc, quantity: 8 }, { ingredientId: sugar, quantity: 12 }] });
    await deals.markSent(id, "2026-11-30T20:50:00+08:00");
    await deals.answer(id, { text: "OK boss RM299.99 for all.", outcome: { kind: "accept", total: 299.99 } });
    expect(await deals.list({ deliverOn: tomorrow })).toEqual([expect.objectContaining({ id, supplierId: penang, status: "agreed", agreedTotal: 299.99, askedTotal: 314.8, discount: 14.81 })]);
    const { orders } = await store.orders(OWNER).fromComparison({ today, lines });
    const order = orders.find((o) => o.supplier === "Penang Baking Supply")!;
    expect(order).toMatchObject({ total: 299.99, discount: 14.81 });
    expect(order.lines.map((l) => l.unitPrice).sort()).toEqual([17.6, 4.6, 9.9].sort());
  });

  test("no longer holds once the order changes: the purchase order is at the Supplier's prices and the deal says so", async () => {
    const { store, lines, penang, butter, choc, sugar } = await shop();
    const deals = store.deals(OWNER);
    const id = await deals.draft({ supplierId: penang, deliverOn: tomorrow, kind: "discount", text: "Could you offer a discount?", askedTotal: 314.8,
      lines: [{ ingredientId: butter, quantity: 12 }, { ingredientId: choc, quantity: 8 }, { ingredientId: sugar, quantity: 12 }] });
    await deals.markSent(id, "2026-11-30T20:50:00+08:00");
    await deals.answer(id, { text: "OK", outcome: { kind: "accept", total: 300 } });
    const more = lines.map((l) => (l.ingredientId === butter ? { ...l, quantity: 24 } : l));
    const { orders } = await store.orders(OWNER).fromComparison({ today, lines: more });
    expect(orders.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({ total: 433.6, discount: 0 });
    expect((await deals.list({ deliverOn: tomorrow }))[0]).toMatchObject({ status: "changed" });
  });

  test("an answer handed to the Owner can be entered again, agreed by the Owner, or closed (review r4, B3)", async () => {
    const { store, penang, butter, choc, sugar } = await shop();
    const deals = store.deals(OWNER);
    const lines = [{ ingredientId: butter, quantity: 12 }, { ingredientId: choc, quantity: 8 }, { ingredientId: sugar, quantity: 12 }];
    const draft = async () => {
      const id = await deals.draft({ supplierId: penang, deliverOn: tomorrow, kind: "discount", text: "Discount?", askedTotal: 314.8, lines });
      await deals.markSent(id, "2026-11-30T20:50:00+08:00");
      await deals.answer(id, { text: "RM30", outcome: { kind: "ask_owner", reason: "RM 30.00 is 90% less than the order: check the reply" }, offeredTotal: 30 });
      return id;
    };
    let id = await draft();
    expect((await deals.list({ deliverOn: tomorrow })).at(-1)).toMatchObject({ status: "owner", offeredTotal: 30 });
    await deals.reopen(id);
    expect((await deals.list({ deliverOn: tomorrow })).at(-1)).toMatchObject({ status: "sent", offeredTotal: null, replyText: null });
    await deals.answer(id, { text: "RM30", outcome: { kind: "ask_owner", reason: "x" }, offeredTotal: 30 });
    await deals.acceptAsOwner(id, 30);
    expect((await deals.list({ deliverOn: tomorrow })).at(-1)).toMatchObject({ status: "agreed", agreedTotal: 30, byOwner: true, discount: 284.8 });
    await expect(deals.reopen(id)).rejects.toThrow(/handed to you/);
    id = await draft();
    await deals.decline(id);
    expect((await deals.list({ deliverOn: tomorrow })).at(-1)).toMatchObject({ status: "closed" });
  });

  test("the Owner's chosen Supplier is kept for the delivery day", async () => {
    const { store, dairy, butter } = await shop();
    await store.deals(OWNER).choose({ ingredientId: butter, deliverOn: tomorrow, supplierId: dairy });
    expect(await store.deals(OWNER).choices({ deliverOn: tomorrow })).toEqual(new Map([[butter, dairy]]));
    await store.deals(OWNER).choose({ ingredientId: butter, deliverOn: tomorrow, supplierId: null });
    expect(await store.deals(OWNER).choices({ deliverOn: tomorrow })).toEqual(new Map());
  });

  test("Staff are refused", async () => {
    const { db, store } = await shop();
    await expect(db.as(STAFF).query(`select * from order_deals`)).rejects.toThrow(/permission denied/);
    await expect(db.as(STAFF).query(`select * from item_choices`)).rejects.toThrow(/permission denied/);
    await expect(store.deals(STAFF).list({ deliverOn: tomorrow })).rejects.toThrow();
  });
});
