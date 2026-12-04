// The demo store runs the AI Purchasing Assistant's whole evening (design pic/stockvia-quotes-*.png):
// compare at 8:30 pm, counter-offer, the reply read by the sample reader, the agreed price, the orders.
import { describe, expect, test } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { openBakery } from "../../day/index.js";
import { sampleQuoteReader } from "../../quote-reader/mock.js";
import { mockVision } from "../../vision/mock.js";
import { RETAIL_REPLY, RETAIL_REPLY_SAMPLES, seedRetailDemo } from "../retail-demo-data.js";

const today = "2026-11-30";
const tomorrow = "2026-12-01";

describe("the demo's purchasing evening", () => {
  test("8:30 pm → 9:25 pm: RM 314.80 at Penang (RM 7.20 by combining), RM 17.20 countered, RM 17.30 agreed, orders RM 312.40 + RM 148.80", async () => {
    const db = await openDb();
    const { ingredientId, supplierId } = await seedRetailDemo(db);
    const store = openBakery({ db, vision: mockVision({}), retail: true, name: "Stockvia Ingredients" });
    const id = (name: string) => ingredientId[name]!;
    const lines = [
      { ingredientId: id("Dairy Segar Unsalted Butter 250 g"), quantity: 12, neededBy: tomorrow },
      { ingredientId: id("Cocoa House Dark Chocolate 500 g"), quantity: 8, neededBy: tomorrow },
      { ingredientId: id("Sweet Mill Caster Sugar 1 kg"), quantity: 12, neededBy: tomorrow },
      { ingredientId: id("Mill House Cake Flour 1 kg"), quantity: 24, neededBy: tomorrow },
      // The demo's Buy step also has cream (6): no Supplier quoted it.
      { ingredientId: id("Dairy Segar Whipping Cream 1 L"), quantity: 6, neededBy: tomorrow },
    ];

    // 8:30 pm: compare.
    const first = await store.quotes(OWNER).compareOrder({ today, lines });
    expect(first.orders.map((o) => [o.supplier, o.total, o.freeDelivery])).toEqual([["Penang Baking Supply", 314.8, true]]);
    expect([first.itemByItemTotal, first.savedByCombining]).toEqual([322, 7.2]);
    expect(first.moved).toEqual([{ item: "Dairy Segar Unsalted Butter 250 g", from: "Dairy Segar", to: "Penang Baking Supply" }]);
    expect(first.unassigned).toEqual([{ item: "Dairy Segar Whipping Cream 1 L", reason: "no quote yet", kind: "no_quote", onRecord: true }]);
    expect(first.contract).toEqual([{ item: "Mill House Cake Flour 1 kg", supplier: "Kilang Tepung Maju", quantity: 24, unitPrice: 6.2, arrivesOn: tomorrow }]);
    // Whole-order amounts against the usual Supplier's price on record (20 Nov).
    expect(first.versusLastPaid.items.map((i) => [i.item, i.saved])).toEqual([
      ["Dairy Segar Unsalted Butter 250 g", 7.2], ["Cocoa House Dark Chocolate 500 g", -8.8], ["Sweet Mill Caster Sugar 1 kg", 0],
    ]);

    // Counter-offer: best recent real price RM 16.80 (Dairy Segar, 25 Nov); the samples never count.
    const { negotiation, draft } = await store.negotiations(OWNER).open({ supplierId: supplierId["Penang Baking Supply"]!, ingredientId: id("Cocoa House Dark Chocolate 500 g"), quantity: 8, deliverOn: tomorrow, today });
    expect(negotiation).toMatchObject({ firstOffer: 17.6, counterOffer: 17.2, target: { unitPrice: 16.8, supplier: "Dairy Segar", quotedOn: "2026-11-25" } });
    expect(draft!.text).toContain("could you do RM 17.20 each");
    await store.negotiations(OWNER).markSent(negotiation.id, "2026-11-30T20:41:00+08:00");

    // 9:22 pm: the reply, read without an ILMU key by the sample reader, through the same checks.
    const read = await sampleQuoteReader(RETAIL_REPLY_SAMPLES).read(RETAIL_REPLY, { supplier: "Penang Baking Supply", item: "Cocoa House Dark Chocolate 500 g", unit: "pcs", quantity: 8, today });
    expect(read).toMatchObject({ ok: true, reading: { unitPrice: 17.3, arrivesOn: tomorrow, validUntil: "2026-12-05", deliveryFee: null } });
    const after = await store.negotiations(OWNER).reply(negotiation.id, { text: RETAIL_REPLY, reading: read.ok ? read.reading : (null as never), today, at: "2026-11-30T21:20:00+08:00" });
    expect(after).toMatchObject({ status: "ready", proposedPrice: 17.3 });
    expect(await store.negotiations(OWNER).accept(negotiation.id)).toMatchObject({ status: "accepted", agreedPrice: 17.3, saved: 2.4 });

    // 9:25 pm: the orders.
    const { orders, unquoted } = await store.orders(OWNER).fromComparison({ today, lines });
    // Cream stays with Dairy Segar at its price on record (6 × RM 17.50): never dropped.
    expect(orders.map((o) => [o.supplier, o.total])).toEqual([["Dairy Segar", 105], ["Kilang Tepung Maju", 148.8], ["Penang Baking Supply", 312.4]]);
    expect(unquoted).toEqual([{ item: "Dairy Segar Whipping Cream 1 L", supplier: "Dairy Segar", reason: "no quote yet" }]);
    const again = await store.quotes(OWNER).compareOrder({ today, lines });
    expect(again.savedByCombining).toBe(7.2);
  });
});
