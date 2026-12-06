// Ticket real-shop/08 at the store seam: the shop's Buy list is the lead-time reorder (the same calculation
// the morning push will read), it works with hundreds of POS products that have no stock item, and the
// Owner opens a festival's season buy from the banner (screen 17); the choice survives a restart.
import { describe, expect, test } from "vitest";
import { addDays, openBakery } from "../../day/index.js";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
/** Saturday 5 Dec 2026, 9 pm in Malaysia: the Owner's evening. */
const EVENING = () => new Date("2026-12-05T21:00:00+08:00");

async function shopWith(setup: (db: Db, add: (name: string, category: string) => Promise<{ productId: number; stockItemId: number }>) => Promise<void>) {
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const [supplier] = await db.as(OWNER).query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Kedai Bekal', '60123456789', 24, 3) returning id`,
  );
  const add = (name: string, category: string) =>
    bakery.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: 1, sellingPrice: 10, supplierId: supplier!.id, stockStartedOn: "2026-12-06" });
  await setup(db, add);
  return { db, bakery, open: () => openShopStore({ db, now: EVENING }) };
}

/** `units` sold of each product every day of the 8 weeks to Sat 5 Dec. */
const eightWeeks = (products: [string, number][]) => {
  let csv = HEAD;
  for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) for (const [p, units] of products) csv += `${p.slice(0, 4)}-${d},${d}T12:00:00+08:00,${p},${units},10.00\n`;
  return csv;
};

const lines = (buy: { orders: { lines: { ingredient: string; quantity: number }[] }[] }) => buy.orders.flatMap((o) => o.lines).map((l) => [l.ingredient, Number(l.quantity)]);

describe("the shop's Buy list", () => {
  test("is the lead-time reorder: 3 days' lead + the 7-day cycle from tomorrow, the same numbers the reorder gives", async () => {
    const s = await shopWith(async (_db, add) => { await add("Cake box 8in", "Boxes"); });
    await s.bakery.sales(OWNER).importPosCsv(eightWeeks([["Cake box 8in", 5]]));
    const buy = await (await s.open()).owner().whatToBuy();
    // 10 days × 5 = 50, nothing on the shelf: 50 (tomorrow's one-day forecast would have ordered 5).
    expect(lines(buy)).toEqual([["Cake box 8in", 50]]);
    expect(buy.orders[0]!.deliverOn).toBe("2026-12-08");
    expect(buy.salesTo).toBe("2026-12-05");
    expect(buy.season).toBeNull();
    const reorder = await s.bakery.planning(OWNER).reorder({ today: "2026-12-05" });
    expect(lines(reorder)).toEqual(lines(buy));
  });

  test("500 POS products without a stock item do not break it, and only the linked item is ordered", async () => {
    const s = await shopWith(async (db, add) => {
      await add("Cake box 8in", "Boxes");
      await db.as(OWNER).query(`insert into products (name, category, price) select 'POS item ' || n, 'Other', 5 from generate_series(1, 500) n`);
    });
    // The box and 59 of the others sell every day (a full export of 500 is in the day package's test).
    await s.bakery.sales(OWNER).importPosCsv(eightWeeks([["Cake box 8in", 5], ...Array.from({ length: 59 }, (_, i): [string, number] => [`POS item ${i + 1}`, 1])]));
    const owner = (await s.open()).owner();
    expect(lines(await owner.whatToBuy())).toEqual([["Cake box 8in", 50]]);
    expect((await owner.tomorrowPlan()).items).toHaveLength(501);
  }, 120_000);

  test("the CNY banner, and the season buy opened from it, kept across a restart and closed again", async () => {
    const s = await shopWith(async (db, add) => {
      await add("Pineapple jam 1kg", "CNY jams");
      await add("Plain flour 1kg", "Flour");
      await db.as(OWNER).query(`insert into festive_uplifts (festival, category, from_day, to_day, factor) values ('CNY', 'CNY jams', '2026-12-10', '2027-02-05', 1.8)`);
    });
    await s.bakery.sales(OWNER).importPosCsv(eightWeeks([["Pineapple jam 1kg", 5], ["Plain flour 1kg", 5]]));
    const owner = (await s.open()).owner();
    const usual = await owner.whatToBuy();
    expect(usual.season).toEqual({ festival: "CNY", until: "2027-02-05", categories: ["CNY jams"], factors: [1.8], open: false });
    // Jam: 6–9 Dec 4 × 5 + 10–15 Dec 6 × 9 = 74; flour 50.
    expect(lines(usual)).toEqual([["Pineapple jam 1kg", 74], ["Plain flour 1kg", 50]]);

    const season = await owner.setSeasonBuy("CNY");
    expect(season.season?.open).toBe(true);
    // Jam to 5 Feb: 4 × 5 + 58 × 9 = 542; flour stays on its cycle.
    expect(lines(season)).toEqual([["Pineapple jam 1kg", 542], ["Plain flour 1kg", 50]]);

    const again = (await s.open()).owner();
    expect(lines(await again.whatToBuy())).toEqual([["Pineapple jam 1kg", 542], ["Plain flour 1kg", 50]]);
    await expect(again.setSeasonBuy("Raya")).rejects.toThrow(/No uplift is set for Raya/);
    expect((await again.whatToBuy()).season?.open).toBe(true);
    expect(lines(await again.setSeasonBuy(null))).toEqual([["Pineapple jam 1kg", 74], ["Plain flour 1kg", 50]]);
  });
});
