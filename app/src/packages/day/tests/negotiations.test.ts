// Negotiations kept in the database (ADR-0007, review 2026-12-03 r3): the Supplier's first offer, the
// one counter-offer, every message in and out, and the outcome, so a saved reply never starts a
// second counter-offer and the Owner can read the whole thread back.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

const SHOP = "Stockvia Ingredients";

async function shop() {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true, name: SHOP });
  const supplier = async (name: string, contract = false) =>
    (await db.as(OWNER).query<{ id: number }>(
      `insert into suppliers (name, whatsapp, return_window_hours, is_contract) values ($1, '60111000004', 24, $2) returning id`, [name, contract],
    ))[0]!.id;
  const penang = await supplier("Penang Baking Supply");
  const dairy = await supplier("Dairy Segar");
  const kilang = await supplier("Kilang Tepung Maju", true);
  const choc = (await store.catalog(OWNER).addProduct({ name: "Cocoa House Dark Chocolate 500 g", unit: "pcs", packSize: 8, sellingPrice: 21.9, supplierId: penang, stockStartedOn: "2026-11-01" })).stockItemId;
  const q = { minimumQuantity: 0, validUntil: "2026-12-05", source: "price_list" as const };
  await store.quotes(OWNER).add({ ...q, supplierId: penang, ingredientId: choc, unitPrice: 17.6, deliveryFee: 15, freeDeliveryFrom: 150, arrivesOn: "2026-12-01", quotedOn: "2026-11-29" });
  // Dairy's RM 16.80 arrives too late for Tuesday, but it is a real price for the same 8 pcs.
  await store.quotes(OWNER).add({ ...q, supplierId: dairy, ingredientId: choc, unitPrice: 16.8, deliveryFee: 0, arrivesOn: "2026-12-03", quotedOn: "2026-11-25" });
  await store.assistant(OWNER).setItemLimit(choc, 18);
  const open = () => store.negotiations(OWNER).open({ supplierId: penang, ingredientId: choc, quantity: 8, deliverOn: "2026-12-01", today: "2026-11-30" });
  const reply = (text: string, unitPrice: number) => ({
    text, today: "2026-11-30", at: "2026-11-30T21:20:00+08:00",
    reading: { unitPrice, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null },
  });
  return { db, store, penang, dairy, kilang, choc, open, reply };
}

describe("a negotiation, kept", () => {
  test("RM 17.60 within the RM 18.00 limit, best recent price RM 16.80 (Dairy Segar): one counter-offer, RM 17.20, drafted not sent", async () => {
    const { open } = await shop();
    const { negotiation, draft } = await open();
    expect(negotiation).toMatchObject({
      supplier: "Penang Baking Supply", item: "Cocoa House Dark Chocolate 500 g", quantity: 8,
      firstOffer: 17.6, counterOffer: 17.2, maxUnitPrice: 18, status: "countered", agreedPrice: null,
      target: { unitPrice: 16.8, supplier: "Dairy Segar", quotedOn: "2026-11-25" },
    });
    expect(draft!.text).toContain("could you do RM 17.20 each, for delivery on 1 Dec 2026?");
    expect(negotiation.messages).toEqual([{ direction: "out", text: draft!.text, sentAt: null, entered: false }]);
  });

  test("the reply RM 17.30 (not over their first offer) waits for the Owner's OK; accepted: RM 2.40 less, every message kept", async () => {
    const { store, open, reply, choc } = await shop();
    const { negotiation } = await open();
    const desk = store.negotiations(OWNER);
    await desk.markSent(negotiation.id, "2026-11-30T20:41:00+08:00");
    const ready = await desk.reply(negotiation.id, reply("Boss RM17.30 lowest, cocoa price naik. Can send Tuesday. Price until 5/12.", 17.3));
    expect(ready).toMatchObject({ status: "ready", proposedPrice: 17.3, agreedPrice: null, saved: 0 });
    const after = await desk.accept(negotiation.id);
    expect(after).toMatchObject({ status: "accepted", agreedPrice: 17.3, saved: 2.4 });
    expect(after.messages.map((m) => [m.direction, m.sentAt !== null])).toEqual([["out", true], ["in", true]]);
    // The reply is a quote now: 8 × RM 17.30 = RM 138.40, plus the RM 15.00 delivery kept from Penang's price list
    // (alone this is under its free delivery from RM 150; in a whole order with other items it is free).
    const compared = await store.quotes(OWNER).compare({ ingredientId: choc, quantity: 8, neededBy: "2026-12-01", today: "2026-11-30" });
    expect(compared.recommended).toMatchObject({ supplier: "Penang Baking Supply", unitPrice: 17.3, total: 153.4 });
  });

  test("never a second counter-offer: not while one is open, not after a price was agreed", async () => {
    const { store, open, reply } = await shop();
    const { negotiation } = await open();
    const desk = store.negotiations(OWNER);
    await expect(open()).rejects.toThrow("Already negotiating Cocoa House Dark Chocolate 500 g with Penang Baking Supply");
    await desk.reply(negotiation.id, reply("RM17.30 lowest. Can send Tuesday.", 17.3));
    await expect(open()).rejects.toThrow("Already negotiating Cocoa House Dark Chocolate 500 g with Penang Baking Supply");
    await desk.accept(negotiation.id);
    await expect(open()).rejects.toThrow("RM 17.30 is already agreed with Penang Baking Supply for 1 Dec");
    await expect(desk.reply(negotiation.id, reply("RM17.00 ok. Can send Tuesday.", 17))).rejects.toThrow("This negotiation is already decided");
    await expect(desk.accept(negotiation.id)).rejects.toThrow("Nothing to accept: the negotiation is accepted");
  });

  test("a reply above their first offer goes to the Owner, with the reason", async () => {
    const { store, open, reply } = await shop();
    const { negotiation } = await open();
    const after = await store.negotiations(OWNER).reply(negotiation.id, reply("RM17.90 boss. Can send Tuesday.", 17.9));
    expect(after).toMatchObject({ status: "owner", agreedPrice: null, ownerReason: "RM 17.90 is more than their first offer of RM 17.60", ownerCase: "over_first_offer" });
  });

  test("a reply without a price, or arriving too late, never gets stuck: it goes to the Owner, who can close it", async () => {
    const { store, open, reply, choc, penang } = await shop();
    const desk = store.negotiations(OWNER);
    const { negotiation } = await open();
    const noPrice = await desk.reply(negotiation.id, { ...reply("Sorry boss cannot", 17.3), reading: { ...reply("", 0).reading, unitPrice: null } });
    expect(noPrice).toMatchObject({ status: "owner", ownerReason: "The reply gives no unit price: read it and decide", ownerCase: "no_price" });
    expect(noPrice.messages.map((m) => m.direction)).toEqual(["out", "in"]);
    // Nothing was saved as a quote: Penang's price is still RM 17.60.
    expect((await store.quotes(OWNER).compare({ ingredientId: choc, quantity: 8, neededBy: "2026-12-01", today: "2026-11-30" })).recommended?.unitPrice).toBe(17.6);
    const closed = await desk.close(negotiation.id, "No deal this week");
    expect(closed).toMatchObject({ status: "closed", ownerReason: "No deal this week", ownerCase: null });

    // Closed for 1 Dec: no second counter-offer for that delivery. A later delivery is a new negotiation.
    await expect(open()).rejects.toThrow("already negotiated with Penang Baking Supply for 1 Dec: decide yourself");
    const second = (await desk.open({ supplierId: penang, ingredientId: choc, quantity: 8, deliverOn: "2026-12-02", today: "2026-11-30" })).negotiation;
    const late = await desk.reply(second.id, { ...reply("RM17.30 can send Thursday.", 17.3), reading: { ...reply("", 17.3).reading, arrivesOn: "2026-12-03" } });
    expect(late).toMatchObject({ status: "owner", ownerReason: "RM 17.30 arrives 3 Dec, after it is needed (2 Dec)", ownerCase: "too_late" });
  });

  test("the Owner can take over at any point: the assistant stops", async () => {
    const { store, open, reply } = await shop();
    const desk = store.negotiations(OWNER);
    const { negotiation } = await open();
    await desk.reply(negotiation.id, reply("RM17.30 lowest. Can send Tuesday.", 17.3));
    expect(await desk.decideMyself(negotiation.id)).toMatchObject({ status: "owner", ownerReason: "You decide", ownerCase: "yours" });
  });

  test("a reply whose values the Owner typed is kept as entered by the Owner (review r4)", async () => {
    const { store, open, reply } = await shop();
    const desk = store.negotiations(OWNER);
    const { negotiation } = await open();
    const after = await desk.reply(negotiation.id, { ...reply("RM17.30 lowest. Can send Tuesday.", 17.3), entered: true });
    expect(after.messages.map((m) => [m.direction, m.entered])).toEqual([["out", false], ["in", true]]);
  });

  test("a contract Supplier, or an item without a limit, is never negotiated; Staff cannot see negotiations", async () => {
    const { db, store, kilang, dairy, choc } = await shop();
    await store.quotes(OWNER).add({ minimumQuantity: 0, validUntil: "2026-12-05", source: "price_list", supplierId: kilang, ingredientId: choc, unitPrice: 17, deliveryFee: 0, arrivesOn: "2026-12-01", quotedOn: "2026-11-29" });
    await expect(store.negotiations(OWNER).open({ supplierId: kilang, ingredientId: choc, quantity: 8, deliverOn: "2026-12-01", today: "2026-11-30" }))
      .rejects.toThrow("Kilang Tepung Maju has a contract: its price is never negotiated");
    await store.assistant(OWNER).setItemLimit(choc, null);
    await expect(store.negotiations(OWNER).open({ supplierId: dairy, ingredientId: choc, quantity: 8, deliverOn: "2026-12-01", today: "2026-11-30" }))
      .rejects.toThrow("Set the most you would pay per pcs for Cocoa House Dark Chocolate 500 g first");
    await expect(db.as(STAFF).query(`select * from negotiations`)).rejects.toThrow(/permission denied/);
    await expect(db.as(STAFF).query(`select * from negotiation_messages`)).rejects.toThrow(/permission denied/);
  });
});
