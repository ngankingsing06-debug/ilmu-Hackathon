// In the shop the Buy list is the lead-time reorder (ticket real-shop/08): each draft arrives today + its
// Supplier's lead days. A quote arriving then is on time, on the Quotes step and in the agent's quote round
// (ticket real-shop/06); "tomorrow" is only the demo's one-day list.
import { describe, expect, test } from "vitest";
import { addDays, openBakery } from "../../day/index.js";
import { openDb, OWNER } from "../../db/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
/** Saturday 5 Dec 2026, 9 pm in Malaysia; Kedai Bekal delivers 3 days after an order: Tue 8 Dec. */
const EVENING = () => new Date("2026-12-05T21:00:00+08:00");

async function shop() {
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const [supplier] = await db.as(OWNER).query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Kedai Bekal', '60123456789', 24, 3) returning id`,
  );
  const box = await bakery.catalog(OWNER).addProduct({ name: "Cake box 8in", category: "Boxes", unit: "pcs", packSize: 1, sellingPrice: 10, supplierId: supplier!.id, stockStartedOn: "2026-12-06" });
  let csv = HEAD;
  for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) csv += `box-${d},${d}T12:00:00+08:00,Cake box 8in,5,10.00\n`;
  await bakery.sales(OWNER).importPosCsv(csv);
  await db.as(OWNER).query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 1.2, '2026-11-20')`, [supplier!.id, box.stockItemId]);
  await db.as(OWNER).query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 1.5)`, [box.stockItemId]);
  // Their quote: arrives Tue 8 Dec, the day the reorder plans the delivery.
  await bakery.quotes(OWNER).add({ supplierId: supplier!.id, ingredientId: box.stockItemId, unitPrice: 1.2, deliveryFee: 0, quotedOn: "2026-12-05", arrivesOn: "2026-12-08", validUntil: "2026-12-12", source: "price_list" });
  const store = await openShopStore({ db, now: EVENING, messaging: memoryConnections().messaging });
  return { store, supplierId: Number(supplier!.id), itemId: box.stockItemId };
}

describe("the need date in the shop is the reorder's delivery day", () => {
  test("on Quotes, a quote arriving on the reorder's delivery day (lead 3) is not late", async () => {
    const { store } = await shop();
    const owner = store.owner();
    expect((await owner.whatToBuy()).orders[0]!.deliverOn).toBe("2026-12-08");
    const quotes = await owner.purchasing.compare();
    expect(quotes.held).toEqual([]);
    expect(quotes.items[0]!.options.find((o) => o.supplier === "Kedai Bekal")!.excluded).toBeNull();
  });

  test("the agent's quote round asks for the reorder's delivery day, not tomorrow", async () => {
    const { store } = await shop();
    const started = await store.negotiation().askForQuotes();
    expect(started.asked).toMatchObject([{ supplier: "Kedai Bekal", items: ["Cake box 8in"] }]);
    const card = (await store.negotiation().board()).waiting[0]!;
    expect(card.needBy).toBe("2026-12-08");
  });
});
