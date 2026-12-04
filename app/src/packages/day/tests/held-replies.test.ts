// Review 2026-12-03 r5, N1–N3, N7: a reply the Owner must decide on never hides a still-valid better
// quote; item limits hold in the comparison and the orders too; the Owner can agree to a held reply;
// what needs the Owner is listed; and the same evening never brings a second counter-offer.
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
    (await owner.query<{ id: number }>(`insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ($1, '60111000004', 24, 1) returning id`, [name]))[0]!.id;
  const penang = await supplier("Penang Baking Supply");
  const dairy = await supplier("Dairy Segar");
  const choc = (await store.catalog(OWNER).addProduct({ name: "Dark Chocolate 500 g", unit: "pcs", packSize: 8, sellingPrice: 21.9, supplierId: penang, stockStartedOn: "2026-11-01" })).stockItemId;
  await owner.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 16.5, '2026-11-20')`, [penang, choc]);
  const q = { minimumQuantity: 0, validUntil: "2026-12-05", source: "price_list" as const, deliveryFee: 0 };
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: choc, unitPrice: 17.6, arrivesOn: tomorrow, quotedOn: "2026-11-29" });
  await store.quotes(OWNER).add({ ...q, supplierId: dairy, ingredientId: choc, unitPrice: 16.8, arrivesOn: "2026-12-03", quotedOn: "2026-11-25" });
  await store.assistant(OWNER).setItemLimit(choc, 18);
  const desk = store.negotiations(OWNER);
  const open = () => desk.open({ supplierId: penang, ingredientId: choc, quantity: 8, deliverOn: tomorrow, today });
  const reply = (id: number, text: string, unitPrice: number, arrivesOn = tomorrow) =>
    desk.reply(id, { text, today, at: "2026-11-30T21:20:00+08:00", reading: { unitPrice, arrivesOn, validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null } });
  const lines = [{ ingredientId: choc, quantity: 8, neededBy: tomorrow }];
  const chocolateOrder = async () => (await store.orders(OWNER).fromComparison({ today, lines })).orders.flatMap((o) => o.lines.map((l) => [o.supplier, l.unitPrice]));
  return { store, owner, penang, choc, desk, open, reply, lines, chocolateOrder };
}

describe("a reply the Owner must decide on is held", () => {
  test("'RM17.30, can send Thursday' is held: the order still uses Penang's valid RM 17.60 for Tuesday, never the old RM 16.50", async () => {
    const { open, reply, chocolateOrder, store, lines } = await shop();
    const { negotiation } = await open();
    expect(await reply(negotiation.id, "RM17.30 ok, can send Thursday.", 17.3, "2026-12-03")).toMatchObject({ status: "owner" });
    expect((await store.quotes(OWNER).compareOrder({ today, lines })).orders[0]!.lines[0]).toMatchObject({ unitPrice: 17.6 });
    expect(await chocolateOrder()).toEqual([["Penang Baking Supply", 17.6]]);
  });

  test("RM 17.90 (more than their first offer) is held: the order uses RM 17.60 until the Owner agrees to RM 17.90", async () => {
    const { open, reply, chocolateOrder, desk } = await shop();
    const { negotiation } = await open();
    await reply(negotiation.id, "RM17.90 boss. Can send Tuesday.", 17.9);
    expect(await chocolateOrder()).toEqual([["Penang Baking Supply", 17.6]]);
    expect(await desk.agreeAsOwner(negotiation.id)).toMatchObject({ status: "accepted", agreedPrice: 17.9, ownerReason: "You agreed to RM 17.90" });
    expect(await chocolateOrder()).toEqual([["Penang Baking Supply", 17.9]]);
  });

  test("a quote over the Owner's item limit is never recommended nor ordered: it waits for the Owner", async () => {
    const { store, penang, choc, lines } = await shop();
    await store.quotes(OWNER).add({ minimumQuantity: 0, validUntil: "2026-12-05", source: "price_list", deliveryFee: 0, supplierId: penang, ingredientId: choc, unitPrice: 18.5, arrivesOn: tomorrow, quotedOn: today });
    // Penang's newer RM 18.50 is over the limit; its RM 17.60 of 29 Nov still holds to 5 Dec and is used.
    expect((await store.quotes(OWNER).compareOrder({ today, lines })).orders[0]!.lines[0]).toMatchObject({ unitPrice: 17.6 });
    await store.assistant(OWNER).setItemLimit(choc, 17);
    const result = await store.orders(OWNER).fromComparison({ today, lines });
    expect(result.orders).toEqual([]);
    expect(result.held).toEqual([{ item: "Dark Chocolate 500 g", reason: "every usable quote is over your limit of RM 17.00", kind: "over_limit" }]);
  });
});

describe("what needs the Owner, and no second counter-offer", () => {
  test("ready, held and no reply after 12 hours are listed for the Owner", async () => {
    const { open, reply, desk } = await shop();
    const { negotiation } = await open();
    await desk.markSent(negotiation.id, "2026-11-30T08:00:00+08:00");
    expect(await desk.needsYou({ now: "2026-11-30T19:00:00+08:00" })).toEqual([]);
    expect((await desk.needsYou({ now: "2026-11-30T20:30:00+08:00" })).map((n) => [n.id, n.why])).toEqual([[negotiation.id, "No reply 12 hours after you sent it"]]);
    await reply(negotiation.id, "RM17.30 lowest. Can send Tuesday.", 17.3);
    expect((await desk.needsYou({ now: "2026-11-30T21:30:00+08:00" })).map((n) => n.why)).toEqual(["Penang Baking Supply offers RM 17.30: waiting for your OK"]);
  });

  test("closed tonight: no new counter-offer for the same delivery; the Owner decides", async () => {
    const { open, desk } = await shop();
    const { negotiation } = await open();
    await desk.close(negotiation.id, "No deal");
    await expect(open()).rejects.toThrow("Dark Chocolate 500 g was already negotiated with Penang Baking Supply for 1 Dec: decide yourself");
  });
});
