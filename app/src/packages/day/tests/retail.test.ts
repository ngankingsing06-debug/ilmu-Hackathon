// The small retailer's day (grilling-log Q37, .scratch/retail-pivot/spec.md): a product is a stock
// item, a sale moves stock, running out is a stock-out, and the Reorder list says what to buy.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";

async function miniMarket() {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true });
  const [supplier] = await db.as(OWNER).query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Ladang Telur', '60123456789', 24, 2) returning id`,
  );
  const eggs = await store.catalog(OWNER).addProduct({
    name: "Eggs tray", unit: "pcs", packSize: 12, sellingPrice: 13.9, supplierId: supplier!.id, safetyStock: 10, stockStartedOn: "2026-10-01",
  });
  /** Receive `quantity` of a product, all accepted (retail stock needs its expiry date). */
  async function receive(productStock: number, quantity: number, at: string) {
    const r = store.receiving(STAFF);
    const id = await r.start({ supplierId: supplier!.id, receivedAt: at });
    const line = await r.addLine(id, { ingredientId: productStock, deliveredQuantity: quantity });
    await r.setExpiry(line, "2027-06-30");
    await r.confirmLine(line, { rejectedQuantity: 0 });
    await r.close(id);
  }
  return { db, store, supplierId: supplier!.id, eggs, receive };
}

describe("a product is a stock item, and a sale moves stock", () => {
  test("adding a product creates what the POS sells and what the shelf holds, in one step", async () => {
    const { store, eggs } = await miniMarket();
    expect(eggs).toEqual({ productId: expect.any(Number), stockItemId: expect.any(Number) });
    expect(await store.catalog(OWNER).list()).toEqual([
      { productId: eggs.productId, stockItemId: eggs.stockItemId, name: "Eggs tray", unit: "pcs", packSize: 12, sellingPrice: 13.9, supplier: "Ladang Telur", safetyStock: 10 },
    ]);
  });

  test("40 received, 15 sold: 25 on hand; importing the same export again changes nothing", async () => {
    const { store, eggs, receive } = await miniMarket();
    await receive(eggs.stockItemId, 40, "2026-12-01T08:00:00+08:00");
    const csv = `${HEAD}R1,2026-12-01T10:00:00+08:00,Eggs tray,10,13.90\nR2,2026-12-01T15:00:00+08:00,Eggs tray,5,13.90\n`;
    await store.sales(OWNER).importPosCsv(csv);
    expect(await store.stock(OWNER).onHand()).toEqual({ "Eggs tray": 25 });
    await store.sales(OWNER).importPosCsv(csv);
    expect(await store.stock(OWNER).onHand()).toEqual({ "Eggs tray": 25 });
  });

  test("selling more than the shelf holds is recorded (the till already sold it) and flagged", async () => {
    const { store, eggs, receive } = await miniMarket();
    await receive(eggs.stockItemId, 10, "2026-12-01T08:00:00+08:00");
    const result = await store.sales(OWNER).importPosCsv(`${HEAD}R1,2026-12-01T10:00:00+08:00,Eggs tray,12,13.90\n`);
    expect(result.oversold).toEqual(["Eggs tray"]);
    expect(await store.stock(OWNER).onHand()).toEqual({ "Eggs tray": -2 });
  });

  test("the day's stock is what was on the shelf plus what came in; the sale that emptied it is the stock-out time", async () => {
    const { store, eggs, receive } = await miniMarket();
    await receive(eggs.stockItemId, 8, "2026-11-30T08:00:00+08:00");
    await receive(eggs.stockItemId, 12, "2026-12-01T08:00:00+08:00");
    await store.sales(OWNER).importPosCsv(`${HEAD}R1,2026-12-01T10:00:00+08:00,Eggs tray,15,13.90\nR2,2026-12-01T16:20:00+08:00,Eggs tray,5,13.90\n`);
    const day = await store.sales(OWNER).dayCounts("2026-12-01");
    expect(day.products).toEqual([{ product: "Eggs tray", sold: 20, produced: 20, left: 0, soldOutAt: "16:20" }]);
  });
});

describe("the Reorder list", () => {
  test("20 a day, delivery in 2 days plus a 1-day order cycle, safety 10, 35 on hand: order 35, in packs of 12 → 36", async () => {
    const { db, store, eggs, receive, supplierId } = await miniMarket();
    // This Supplier is ordered from every day (ticket real-shop/08: the cycle is per Supplier, default 7).
    await db.as(OWNER).query(`update suppliers set order_cycle_days = 1 where id = $1`, [supplierId]);
    // Eight weeks selling 20 a day at noon, never running out: 20 arrive each morning.
    await receive(eggs.stockItemId, 35, "2026-10-05T07:00:00+08:00");
    let csv = HEAD;
    for (let d = 0; d < 56; d++) {
      const date = new Date(Date.parse("2026-10-06T00:00:00Z") + d * 86_400_000).toISOString().slice(0, 10);
      await receive(eggs.stockItemId, 20, `${date}T07:00:00+08:00`);
      csv += `S${d},${date}T12:00:00+08:00,Eggs tray,19,13.90\nT${d},${date}T19:30:00+08:00,Eggs tray,1,13.90\n`;
    }
    await store.sales(OWNER).importPosCsv(csv);
    expect(await store.stock(OWNER).onHand()).toEqual({ "Eggs tray": 35 });

    // The morning of 1 Dec: sales known to 30 Nov, the order covers 1–3 Dec. Every day sold 20, so the 90% point is 60.
    const { orders } = await store.planning(OWNER).reorder({ today: "2026-12-01", from: "2026-12-01" });
    expect(orders.flatMap((o) => o.lines).map((l) => [l.ingredient, l.quantity])).toEqual([["Eggs tray", 36]]);
    expect(orders[0]!.deliverOn).toBe("2026-12-03");
  });
});
