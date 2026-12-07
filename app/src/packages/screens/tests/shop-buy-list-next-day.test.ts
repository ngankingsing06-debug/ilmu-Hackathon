// The Buy list made yesterday evening is not today's (production, 2026-12-08 01:50: "order from Alat Bakeri" found
// nothing to ask). After midnight "tomorrow" moves on a day, and the drafts suggested for the old day were all
// filtered away except a Supplier whose delivery happened to fall on the new tomorrow. A new day suggests again.
import { describe, expect, test } from "vitest";
import { addDays, openBakery } from "../../day/index.js";
import { openDb, OWNER } from "../../db/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";

describe("the Buy list after midnight", () => {
  test("is suggested again for the new day, so every Supplier's items are still on it and can be asked for", async () => {
    let clock = new Date("2026-12-05T21:00:00+08:00");
    const db = await openDb();
    const bakery = openBakery({ db, vision: mockVision({}), retail: true });
    const [supplier] = await db.as(OWNER).query<{ id: number }>(
      `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Kedai Bekal', '60123456789', 24, 3) returning id`);
    const box = await bakery.catalog(OWNER).addProduct({ name: "Cake box 8in", category: "Boxes", unit: "pcs", packSize: 1, sellingPrice: 10, supplierId: supplier!.id, stockStartedOn: "2026-12-06" });
    let csv = HEAD;
    for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) csv += `box-${d},${d}T12:00:00+08:00,Cake box 8in,5,10.00\n`;
    await bakery.sales(OWNER).importPosCsv(csv);
    await db.as(OWNER).query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 1.2, '2026-11-20')`, [supplier!.id, box.stockItemId]);
    await db.as(OWNER).query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 1.5)`, [box.stockItemId]);
    const store = await openShopStore({ db, now: () => clock, messaging: memoryConnections().messaging });

    const evening = await store.owner().whatToBuy();
    expect(evening.orders.map((o) => [o.supplier, o.deliverOn])).toEqual([["Kedai Bekal", "2026-12-08"]]);

    // 1:50 am the next day: the same shop, nothing sold or received in between.
    clock = new Date("2026-12-06T01:50:00+08:00");
    const night = await store.owner().whatToBuy();
    expect(night.orders.map((o) => [o.supplier, o.deliverOn])).toEqual([["Kedai Bekal", "2026-12-09"]]);
    expect((await store.negotiation().previewQuotes()).requests).toMatchObject([{ supplier: "Kedai Bekal", items: ["Cake box 8in"] }]);
  });
});
