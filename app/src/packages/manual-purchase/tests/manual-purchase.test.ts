// A purchase the Owner builds by hand (user 2026-12-08): any stocked item, also one the system suggests 0 of;
// a draft stays a draft (never on the way, to receive or to pay) until it is sent on Telegram or recorded as
// already ordered; a send goes out once. Tested through the shop's store, with the in-memory messaging port.
import { describe, expect, test } from "vitest";
import { addDays, openBakery } from "../../day/index.js";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { memoryConnections } from "../../connections/memory.js";
import type { SupplierMessaging } from "../../connections/index.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../../screens/shop.js";
import { manualPurchasesFor } from "../index.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
/** Saturday 5 Dec 2026, 9 pm in Malaysia. */
const EVENING = () => new Date("2026-12-05T21:00:00+08:00");

async function shop(options: { messaging?: SupplierMessaging; script?: Parameters<typeof memoryConnections>[0] } = {}) {
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const add = async (name: string, phone: string) => Number((await db.as(OWNER).query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ($1, $2, 24, 3) returning id`, [name, phone]))[0]!.id);
  // Kedai Bekal tapped their Telegram link; Kedai Telefon is reached by phone only.
  const bekal = await add("Kedai Bekal", "60123456789");
  const telefon = await add("Kedai Telefon", "60123456780");
  await db.as(OWNER).query(`insert into supplier_chats (supplier_id, chat_id, tapped_by, bound_at) values ($1, '41', 'Ah Seng', '2026-12-01T09:00:00+08:00')`, [bekal]);
  // A box that sells every day, and a cake tin that has not sold: the system suggests 0 of it.
  const box = await bakery.catalog(OWNER).addProduct({ name: "Cake box 8in", category: "Boxes", unit: "pcs", packSize: 50, sellingPrice: 10, supplierId: bekal, stockStartedOn: "2026-12-06" });
  const tin = await bakery.catalog(OWNER).addProduct({ name: "Round cake tin", category: "Tools", unit: "pcs", packSize: 12, sellingPrice: 30, supplierId: bekal, stockStartedOn: "2026-12-06" });
  let csv = HEAD;
  for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) csv += `box-${d},${d}T12:00:00+08:00,Cake box 8in,5,10.00\n`;
  await bakery.sales(OWNER).importPosCsv(csv);
  await db.as(OWNER).query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 1.2, '2026-11-20')`, [bekal, box.stockItemId]);
  const connections = memoryConnections(options.script);
  const store = await openShopStore({ db, now: EVENING, messaging: options.messaging ?? connections.messaging });
  const sends = () => connections.calls.filter((c) => c.port === "messaging" && c.method === "send");
  return { db, store, manual: await store.manualPurchases(), bekal, telefon, box: box.stockItemId, tin: tin.stockItemId, sends };
}

const purchases = async (db: Db) => (await db.as(OWNER).query<{ id: number; status: string; total: string; deliver_on: string }>(
  `select id, status, total, deliver_on::text as deliver_on from purchase_orders where status <> 'draft' order by id`)).map((o) => ({ ...o, id: Number(o.id), total: Number(o.total) }));

describe("building a purchase by hand", () => {
  test("an item the system suggests 0 of can be added, by the case, and the amounts are exact", async () => {
    const { store, manual, bekal, tin } = await shop();
    const suggested = (await store.owner().whatToBuy()).orders.flatMap((o) => o.lines).filter((l) => l.ingredient === "Round cake tin" && l.quantity > 0);
    expect(suggested).toEqual([]);
    expect((await manual.choices()).items.find((i) => i.ingredientId === tin)).toMatchObject({ name: "Round cake tin", unit: "pcs", caseSize: 12 });

    const draft = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "case", quantity: 2, price: 100 }] });
    expect(draft).toMatchObject({ supplier: "Kedai Bekal", state: "draft", total: 200, expectedOn: null, transport: null, payment: null, note: null });
    // 2 cases of 12 at RM 100 a case: 24 pcs, RM 200.
    expect(draft.lines).toMatchObject([{ item: "Round cake tin", enteredAs: "case", quantity: 2, price: 100, caseSize: 12, units: 24, amount: 200 }]);
  });

  test("a draft is kept, survives tonight's suggested list being remade, and is not a purchase order", async () => {
    const { db, store, manual, bekal, tin, box } = await shop();
    const draft = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 3, price: 9.5 }], note: "Call before delivery" });
    await store.owner().whatToBuy();
    await store.owner().whatToBuy();
    expect((await manual.drafts()).map((d) => d.id)).toEqual([draft.id]);
    expect(await manual.get(draft.id)).toMatchObject({ total: 28.5, note: "Call before delivery" });
    expect(await purchases(db)).toEqual([]);
    expect((await (await store.fulfilment()).orderCounts()).incoming).toBe(0);

    const edited = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 4, price: 9.5 }, { ingredientId: box, enteredAs: "case", quantity: 1, price: 60 }] }, draft.id);
    expect(edited).toMatchObject({ id: draft.id, total: 98, note: null });
    await manual.remove(draft.id);
    expect(await manual.drafts()).toEqual([]);
  });

  test("what is typed is checked: Supplier, item, quantity and price", async () => {
    const { manual, bekal, tin, box } = await shop();
    const line = { ingredientId: tin, enteredAs: "unit", quantity: 1, price: 5 };
    await expect(manual.save({ supplierId: 999, lines: [line] })).rejects.toThrow("Unknown Supplier");
    await expect(manual.save({ supplierId: bekal, lines: [] })).rejects.toThrow("Add at least one item");
    await expect(manual.save({ supplierId: bekal, lines: [{ ...line, ingredientId: 999 }] })).rejects.toThrow("Unknown item");
    await expect(manual.save({ supplierId: bekal, lines: [{ ...line, quantity: 0 }] })).rejects.toThrow("Enter a quantity above 0 for Round cake tin");
    await expect(manual.save({ supplierId: bekal, lines: [{ ...line, quantity: 1.5 }] })).rejects.toThrow("Enter a whole number for Round cake tin");
    await expect(manual.save({ supplierId: bekal, lines: [{ ...line, price: -1 }] })).rejects.toThrow("Enter the price of Round cake tin as an amount in RM");
    await expect(manual.save({ supplierId: bekal, lines: [line, line] })).rejects.toThrow("Each item goes on one line");
    await expect(manual.save({ supplierId: bekal, lines: [{ ingredientId: box, enteredAs: "unit", quantity: 1, price: 1 }], expectedOn: "2026-12-01" })).rejects.toThrow("Pick an arrival day that is today or later");
    await expect(manual.save({ supplierId: bekal, lines: [line], payment: "barter" })).rejects.toThrow("Pick how the order is paid");
  });

  test("Staff can neither see nor make one", async () => {
    const { db, store, manual, bekal, tin } = await shop();
    const draft = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 1, price: 5 }] });
    const chat = undefined as never; // never reached: the role check comes first
    const staff = manualPurchasesFor(db.as(STAFF), { chat, now: () => "2026-12-05T21:00:00+08:00", today: () => "2026-12-05", shop: "Shop", language: () => "en" });
    await expect(staff.drafts()).rejects.toThrow("Only the Owner");
    await expect(staff.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 1, price: 5 }] })).rejects.toThrow("Only the Owner");
    await expect(staff.send(draft.id)).rejects.toThrow("Only the Owner");
    await expect(staff.record(draft.id)).rejects.toThrow("Only the Owner");
    // Postgres itself refuses Staff the tables, whatever the code above says.
    await expect(db.as(STAFF).query(`select 1 from manual_purchases`)).rejects.toThrow(/permission denied/);
    await expect(db.as(STAFF).query(`select 1 from manual_purchase_lines`)).rejects.toThrow(/permission denied/);
  });
});

describe("sending it on Telegram", () => {
  test("after the Owner's Send the message goes out once and the purchase order is sent, with the agreed total", async () => {
    const { db, manual, bekal, tin, sends } = await shop();
    const draft = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "case", quantity: 1, price: 100 }], expectedOn: "2026-12-10", payment: "bank_transfer" });
    const outcome = await manual.send(draft.id);
    expect(outcome).toMatchObject({ status: "sent" });
    expect(sends()).toHaveLength(1);
    const text = String(sends()[0]!.args[1]);
    expect(text).toContain("Round cake tin: 1 case(s) of 12 pcs, RM 100.00 per case = RM 100.00");
    expect(text).toContain("Total: RM 100.00");
    expect(text).toContain("Delivery: 2026-12-10");
    expect(text).toContain("Payment: bank transfer");
    // RM 100 for 12 pcs is RM 8.33 a piece: the order's total stays the RM 100 agreed, not 12 × 8.33.
    expect(await purchases(db)).toMatchObject([{ status: "sent", total: 100, deliver_on: "2026-12-10" }]);
    expect(await manual.drafts()).toEqual([]);
    expect(await manual.get(draft.id)).toMatchObject({ state: "placed", placedAs: "telegram" });
    // Agreeing how to pay is not paying.
    expect((await db.as(OWNER).query<{ payment_status: string }>(`select payment_status from purchase_orders`))[0]!.payment_status).toBe("unpaid");
  });

  test("two Sends at once, and a Send after it is ordered, make one order and one message", async () => {
    const { db, manual, bekal, tin, sends } = await shop();
    const draft = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 2, price: 9 }] });
    const both = await Promise.allSettled([manual.send(draft.id), manual.send(draft.id)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(both.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: expect.stringMatching(/being sent|already ordered/) } });
    await expect(manual.send(draft.id)).rejects.toThrow("already ordered");
    await expect(manual.record(draft.id)).rejects.toThrow("already ordered");
    expect(sends()).toHaveLength(1);
    expect(await purchases(db)).toHaveLength(1);
  });

  test("when the channel refuses the message the draft stays, marked failed, and can be sent again", async () => {
    const script: Parameters<typeof memoryConnections>[0] = { send: { kind: "failed", reason: "Telegram is not answering" } };
    const { db, manual, bekal, tin, sends } = await shop({ script });
    const draft = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 2, price: 9 }] });
    expect(await manual.send(draft.id)).toEqual({ status: "failed", reason: "Telegram is not answering" });
    expect(await manual.get(draft.id)).toMatchObject({ state: "failed", failure: "Telegram is not answering", orderId: null });
    expect(await purchases(db)).toEqual([]);
    script.send = undefined;
    expect(await manual.send(draft.id)).toMatchObject({ status: "sent" });
    expect(sends()).toHaveLength(2);
    expect(await purchases(db)).toHaveLength(1);
  });

  test("when no answer comes back the result is unknown: nothing is sent again until the Owner says they checked", async () => {
    let calls = 0;
    const real = memoryConnections().messaging;
    const messaging: SupplierMessaging = { ...real, send: async (to, text) => {
      calls += 1;
      if (calls === 1) throw new Error("socket hang up");
      return real.send(to, text);
    } };
    const { db, manual, bekal, tin } = await shop({ messaging });
    const draft = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 2, price: 9 }] });
    expect(await manual.send(draft.id)).toEqual({ status: "unknown" });
    expect(await manual.get(draft.id)).toMatchObject({ state: "unknown", orderId: null });
    await expect(manual.send(draft.id)).rejects.toThrow("check the conversation with the Supplier first");
    expect(calls).toBe(1);
    expect(await manual.send(draft.id, { again: true })).toMatchObject({ status: "sent" });
    expect(calls).toBe(2);
    expect(await purchases(db)).toHaveLength(1);
  });

  test("a purchase with a line at RM 0 is not sent on Telegram, and can still be recorded (review D8)", async () => {
    const { db, manual, bekal, tin, sends } = await shop();
    const draft = await manual.save({ supplierId: bekal, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 10, price: 0 }] });
    await expect(manual.send(draft.id)).rejects.toThrow("Type the price of Round cake tin before sending it on Telegram");
    expect(sends()).toHaveLength(0);
    expect(await manual.get(draft.id)).toMatchObject({ state: "draft" });
    await manual.record(draft.id);
    expect(await purchases(db)).toMatchObject([{ total: 0 }]);
  });

  test("a Supplier who is not on Telegram is never sent to", async () => {
    const { db, manual, telefon, tin, sends } = await shop();
    const draft = await manual.save({ supplierId: telefon, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 2, price: 9 }] });
    expect(draft.telegram).toBe(false);
    await expect(manual.send(draft.id)).rejects.toThrow("Kedai Telefon is not connected on Telegram");
    expect(sends()).toHaveLength(0);
    expect(await purchases(db)).toEqual([]);
    expect(await manual.get(draft.id)).toMatchObject({ state: "draft" });
  });
});

describe("recording an order already made by phone", () => {
  test("makes the purchase order without a message, also for a Supplier who is not on Telegram", async () => {
    const { db, store, manual, telefon, tin, sends } = await shop();
    const draft = await manual.save({ supplierId: telefon, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 6, price: 9 }] });
    const { orderId } = await manual.record(draft.id);
    await expect(manual.record(draft.id)).rejects.toThrow("already ordered");
    expect(sends()).toHaveLength(0);
    // No arrival day agreed: the Supplier's 3 lead days stand in, and the purchase still says "to be confirmed".
    expect(await purchases(db)).toMatchObject([{ id: orderId, status: "sent", total: 54, deliver_on: "2026-12-08" }]);
    expect(await manual.ofOrder(orderId)).toMatchObject({ state: "placed", placedAs: "recorded", expectedOn: null });
    expect((await (await store.fulfilment()).orderCounts()).incoming).toBe(1);
    // Nothing was booked or paid by recording it.
    expect(await db.as(OWNER).query(`select 1 from order_transport`)).toEqual([]);
    expect(await db.as(OWNER).query(`select 1 from supplier_payments`)).toEqual([]);
  });

  test("the order then follows the usual steps: details filled in later, received, paid", async () => {
    const { db, store, manual, telefon, tin } = await shop();
    const draft = await manual.save({ supplierId: telefon, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 6, price: 9 }] });
    const { orderId } = await manual.record(draft.id);
    await manual.setTerms(orderId, { expectedOn: "2026-12-12", transport: "self_pickup", payment: "cash_on_delivery", note: "Collect after 2 pm" });
    expect(await manual.ofOrder(orderId)).toMatchObject({ expectedOn: "2026-12-12", transport: "self_pickup", payment: "cash_on_delivery", note: "Collect after 2 pm" });
    expect(await purchases(db)).toMatchObject([{ deliver_on: "2026-12-12" }]);

    const fulfilment = await store.fulfilment();
    expect((await fulfilment.journey(orderId)).lines).toMatchObject([{ item: "Round cake tin" }]);
    await fulfilment.arrivedAsOrdered(orderId, { [tin]: "2027-12-31" });
    expect(await purchases(db)).toMatchObject([{ status: "received" }]);
    await fulfilment.markPaid(orderId);
    expect((await db.as(OWNER).query<{ payment_status: string }>(`select payment_status from purchase_orders where id = $1`, [orderId]))[0]!.payment_status).toBe("paid");
    await expect(manual.setTerms(orderId, { transport: "lalamove" })).rejects.toThrow("received or cancelled");
  });

  test("what is owed after receiving is the amount agreed, also when the price was by the case (review D1)", async () => {
    const { store, manual, telefon, tin } = await shop();
    // 3 cases of 12 at RM 100.01: RM 300.03, although a piece rounds to RM 8.33 (36 x 8.33 = 299.88).
    const draft = await manual.save({ supplierId: telefon, lines: [{ ingredientId: tin, enteredAs: "case", quantity: 3, price: 100.01 }] });
    const { orderId } = await manual.record(draft.id);
    const fulfilment = await store.fulfilment();
    const booked = await fulfilment.arrivedAsOrdered(orderId, { [tin]: "2027-12-31" });
    expect(booked.due).toBe(300.03);
  });

  test("a late order keeps its past arrival day while the rest is changed (review r2)", async () => {
    const { db, manual, telefon, tin } = await shop();
    const draft = await manual.save({ supplierId: telefon, lines: [{ ingredientId: tin, enteredAs: "unit", quantity: 6, price: 9 }], expectedOn: "2026-12-05" });
    const { orderId } = await manual.record(draft.id);
    // Two days on, the goods have not come: the day is in the past now.
    await db.as(OWNER).query(`update manual_purchases set expected_on = '2026-12-03' where order_id = $1`, [orderId]);
    await manual.setTerms(orderId, { expectedOn: "2026-12-03", payment: "cash_on_delivery" });
    expect(await manual.ofOrder(orderId)).toMatchObject({ expectedOn: "2026-12-03", payment: "cash_on_delivery" });
    await expect(manual.setTerms(orderId, { expectedOn: "2026-12-01" })).rejects.toThrow("Pick an arrival day that is today or later");
  });

  test("a send that was cut off (the server stopped) can be edited, deleted or recorded afterwards (review r2)", async () => {
    const { db, manual, bekal, tin } = await shop();
    const line = { ingredientId: tin, enteredAs: "unit", quantity: 2, price: 9 };
    const draft = await manual.save({ supplierId: bekal, lines: [line] });
    await db.as(OWNER).query(`update manual_purchases set state = 'sending', sending_since = '2026-12-05T20:00:00+08:00' where id = $1`, [draft.id]);
    expect(await manual.get(draft.id)).toMatchObject({ state: "unknown" });
    expect(await manual.save({ supplierId: bekal, lines: [{ ...line, quantity: 3 }] }, draft.id)).toMatchObject({ state: "draft", total: 27 });
    await db.as(OWNER).query(`update manual_purchases set state = 'sending', sending_since = '2026-12-05T20:00:00+08:00' where id = $1`, [draft.id]);
    await manual.remove(draft.id);
    expect(await manual.drafts()).toEqual([]);
  });

  test("an order that was not made by hand has no such details to change", async () => {
    const { manual } = await shop();
    expect(await manual.ofOrder(12345)).toBeNull();
    await expect(manual.setTerms(12345, { transport: "lalamove" })).rejects.toThrow("not made by hand");
  });
});

// ILMU fills a draft from the Owner's words (grilling-log Q65): "order 10 round cake tins from Kedai Bekal for today".
// It only fills the draft: sending or recording stays the Owner's tap on the review page.
describe("a draft from the Owner's words", () => {
  test("finds the Supplier and the item by name and fills the quantity, the last price, the day and the note", async () => {
    const { db, manual, box, sends } = await shop();
    const made = await manual.draft({ supplier: "kedai bekal", items: [{ query: "cake box", quantity: 100 }], expectedOn: "2026-12-05", note: "Afternoon delivery" });
    expect(made.unpriced).toEqual([]);
    expect(made.purchase).toMatchObject({ supplier: "Kedai Bekal", state: "draft", expectedOn: "2026-12-05", note: "Afternoon delivery", total: 120 });
    expect(made.purchase.lines).toMatchObject([{ ingredientId: box, enteredAs: "unit", quantity: 100, price: 1.2, units: 100 }]);
    // A draft only: nothing went to the Supplier and no purchase order exists.
    expect(sends()).toHaveLength(0);
    expect(await purchases(db)).toEqual([]);
  });

  test("with no Supplier named, the item's usual Supplier is used; an item with no price on record is named", async () => {
    const { manual } = await shop();
    const made = await manual.draft({ items: [{ query: "round cake tin", quantity: 2, by: "case" }] });
    expect(made.purchase).toMatchObject({ supplier: "Kedai Bekal", total: 0 });
    expect(made.purchase.lines).toMatchObject([{ item: "Round cake tin", enteredAs: "case", quantity: 2, caseSize: 12, units: 24, price: 0 }]);
    expect(made.unpriced).toEqual(["Round cake tin"]);
  });

  test("says what it could not find, or which of several it could be, and makes no draft", async () => {
    const { manual } = await shop();
    await expect(manual.draft({ supplier: "Kedai Lain", items: [{ query: "cake box", quantity: 1 }] })).rejects.toThrow("No Supplier is called Kedai Lain");
    await expect(manual.draft({ supplier: "Kedai", items: [{ query: "cake box", quantity: 1 }] })).rejects.toThrow("Which Supplier do you mean: Kedai Bekal, Kedai Telefon?");
    await expect(manual.draft({ items: [{ query: "milk powder", quantity: 1 }] })).rejects.toThrow("No item you stock matches milk powder");
    await expect(manual.draft({ items: [{ query: "cake", quantity: 1 }] })).rejects.toThrow("Which item do you mean by cake: Cake box 8in, Round cake tin?");
    await expect(manual.draft({ items: [{ query: "cake box", quantity: 0 }] })).rejects.toThrow("Enter a quantity above 0 for Cake box 8in");
    await expect(manual.draft({ items: [] })).rejects.toThrow("Say which item and how many");
    expect(await manual.drafts()).toEqual([]);
  });
});
