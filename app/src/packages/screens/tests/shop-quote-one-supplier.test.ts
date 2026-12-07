// "Buy from Kedai Dua" (ILMU, grilling-log Q63): the Owner may ask only the Suppliers they name. Without a
// choice, every Supplier that sells an item is asked, as before.
import { describe, expect, test } from "vitest";
import { addDays, openBakery } from "../../day/index.js";
import { openDb, OWNER } from "../../db/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
const EVENING = () => new Date("2026-12-05T21:00:00+08:00");

async function shop() {
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const add = async (name: string, phone: string) => Number((await db.as(OWNER).query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ($1, $2, 24, 3) returning id`, [name, phone]))[0]!.id);
  const first = await add("Kedai Bekal", "60123456789");
  const second = await add("Kedai Dua", "60123456780");
  const box = await bakery.catalog(OWNER).addProduct({ name: "Cake box 8in", category: "Boxes", unit: "pcs", packSize: 1, sellingPrice: 10, supplierId: first, stockStartedOn: "2026-12-06" });
  let csv = HEAD;
  for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) csv += `box-${d},${d}T12:00:00+08:00,Cake box 8in,5,10.00\n`;
  await bakery.sales(OWNER).importPosCsv(csv);
  for (const id of [first, second]) await db.as(OWNER).query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 1.2, '2026-11-20')`, [id, box.stockItemId]);
  await db.as(OWNER).query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 1.5)`, [box.stockItemId]);
  const store = await openShopStore({ db, now: EVENING, messaging: memoryConnections().messaging });
  return { store, first, second };
}

describe("asking only the Suppliers the Owner names", () => {
  test("with no choice, every Supplier that sells the item is asked", async () => {
    const { store } = await shop();
    expect((await store.negotiation().previewQuotes()).requests.map((r) => r.supplier)).toEqual(["Kedai Bekal", "Kedai Dua"]);
  });

  test("with a choice, only that Supplier is in the preview and gets the request", async () => {
    const { store, second } = await shop();
    expect((await store.negotiation().previewQuotes([second])).requests).toMatchObject([{ supplierId: second, supplier: "Kedai Dua", items: ["Cake box 8in"] }]);
    const started = await store.negotiation().askForQuotes([second]);
    expect(started.asked.map((a) => a.supplier)).toEqual(["Kedai Dua"]);
    expect((await store.negotiation().board()).waiting.map((w) => w.supplier)).toEqual(["Kedai Dua"]);
  });

  test("a choice that is not a list of Supplier ids is refused, never read as everyone", async () => {
    const { store } = await shop();
    await expect(store.negotiation().askForQuotes(["Kedai Dua"])).rejects.toThrow("Pick the Suppliers to ask");
    await expect(store.negotiation().askForQuotes([0])).rejects.toThrow("Pick the Suppliers to ask");
  });
});
