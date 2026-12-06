// Ticket real-shop/09, spec "Per-Supplier packs": the units per pack in `supplier_items` override the item's
// single pack size for that Supplier when an order is rounded up to whole packs.
import { expect, test } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { addDays, openBakery } from "../index.js";

test("the default Supplier's own pack rounds the order: 34.33 needed, their box of 25 → 50", async () => {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true });
  const owner = db.as(OWNER);
  const [supplier] = await owner.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Kedai Bekal', '60123456789', 24, 3) returning id`,
  );
  const box = await store.catalog(OWNER).addProduct({ name: "Cake box 8in", category: "Boxes", unit: "pcs", packSize: 1, sellingPrice: 10, supplierId: supplier!.id, stockStartedOn: "2026-12-06" });
  let csv = "receipt_id,sold_at,product,quantity,unit_price\n";
  const weekBack = (d: string) => Math.floor((Date.parse("2026-12-06") - Date.parse(d)) / 86_400_000 - 1) / 7 | 0;
  for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) csv += `B-${d},${d}T12:00:00+08:00,Cake box 8in,${weekBack(d) % 2 === 0 ? 4 : 6},10.00\n`;
  await store.sales(OWNER).importPosCsv(csv);
  await store.stock(OWNER).record({ ingredientId: box.stockItemId, quantity: 20, kind: "received", occurredAt: "2026-12-05T20:00:00+08:00", expiryDate: "2027-12-31" });
  const order = async () => (await store.planning(OWNER).reorder({ today: "2026-12-05" })).orders.flatMap((o) => o.lines).map((l) => Number(l.quantity));
  expect(await order()).toEqual([35]);

  // Another Supplier's pack does not count; the default Supplier's does.
  const [other] = await owner.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Kotak Lain', '60123456780') returning id`);
  await owner.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack) values ($1, $2, '{kotak}', 100)`, [other!.id, box.stockItemId]);
  expect(await order()).toEqual([35]);
  await owner.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack) values ($1, $2, '{kotak kek 8}', 25)`, [supplier!.id, box.stockItemId]);
  expect(await order()).toEqual([50]);
});
