// The month's buy plan screen (owner/buy/month): the saved monthly forecast, grouped by Supplier with the day
// the first order must go, priced at the newest Supplier price; the December gap stated; a started month refused.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { saveForecastRun, type ForecastLine } from "../../monthly-forecast/index.js";
import { openShopStore } from "../shop.js";

/** Two Suppliers (lead 2 and 5 days), one item each, a third product with no Supplier; 30 flour on the shelf. */
async function shop(): Promise<Db> {
  const db = await openDb();
  const o = db.as(OWNER);
  const [a] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('Kilang Tepung', '60100000101', 2, 7) returning id`);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('Alat Bakeri', '60100000102', 5, 14) returning id`);
  const item = async (name: string, supplier: number, pack: number, label: string) => {
    const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit, pack_size, default_supplier_id) values ($1, 'pcs', $2, $3) returning id`, [name, pack, supplier]);
    await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack, pack_label) values ($1, $2, array[$3], $4, $5)`, [supplier, i!.id, name, pack, label]);
    await o.query(`insert into products (name, price, stock_item_id, stock_started_on) values ($1, 5, $2, '2026-11-01')`, [name, i!.id]);
    return i!.id;
  };
  const flour = await item("Cake flour 1 kg", a!.id, 12, "carton 12 × 1 kg");
  const tin = await item("Round cake tin 8-inch", b!.id, 24, "carton of 24");
  await o.query(`insert into products (name, price) values ('Piping bags 100 pcs', 12)`);
  await o.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at) values ($1, 30, 'adjustment', '2026-12-01T09:00:00+08:00')`, [flour]);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 4.25, '2026-11-20'), ($3, $4, 18, '2026-11-20')`, [a!.id, flour, b!.id, tin]);
  return db;
}

/** Lead days + order cycle the forecast used, as the pipeline does: Kilang Tepung 2 + 7, Alat Bakeri 5 + 14. */
const COVER: Record<string, number> = { "Cake flour 1 kg": 9, "Round cake tin 8-inch": 19, "Piping bags 100 pcs": 10 };
const line = (product: string, p50: number, safetyStock: number, month = "2027-01"): ForecastLine => ({
  product, month, p50, retailP50: p50 / 2, safetyStock, orderUpTo: Math.round((p50 * COVER[product]! / 31 + safetyStock) * 1000) / 1000,
  serviceLevel: 0.95, why: `expect ${p50}`,
});
const run = (lines: ForecastLine[]) => ({
  asOf: "2026-12-04", source: "test", method: {}, lines,
  backtest: { scores: { "test h=1.0": { blend: 0.2442, mean_56d_no_uplift: 0.3196 } } },
});

describe("the monthly buy plan screen", () => {
  test("next month by Supplier: packs, cost at the newest price, the day the first order must go", async () => {
    const db = await shop();
    await saveForecastRun(db.as(OWNER), run([line("Cake flour 1 kg", 100, 15), line("Round cake tin 8-inch", 40, 10), line("Piping bags 100 pcs", 10, 2)]));
    // 7 Dec, no sales imported: December's forecast from today to the 31st counts as sold before 1 Jan.
    const store = await openShopStore({ db, now: () => new Date("2026-12-07T20:00:00+08:00") });
    const page = await store.monthlyPlan().page();
    expect(page.month).toBe("2027-01");
    expect(page.refused).toBeNull();
    expect(page.run).toMatchObject({ asOf: "2026-12-04", wape: 0.2442, baselineWape: 0.3196 });
    // The Supplier whose order must go first (lead 5 days: 27 Dec) comes first; no Supplier comes last.
    expect(page.suppliers.map((s) => [s.name, s.orderBy, s.late])).toEqual([["Alat Bakeri", "2026-12-27", false], ["Kilang Tepung", "2026-12-30", false], [null, null, false]]);
    const tin = page.suppliers[0]!;
    // The month: 40 + 10 − 0 on the shelf = 50 → 3 cartons of 24 = 72 at RM 18. The first order fills up to what sells
    // until the next delivery (19 days: 24.5) + 10 safety = 34.5 → 2 cartons; the third comes with a later order.
    expect(tin.buying[0]).toMatchObject({ product: "Round cake tin 8-inch", packs: 3, orderUnits: 72, cost: 1296, firstPacks: 2, firstCost: 864, staleCover: false });
    expect(tin).toMatchObject({ firstPacks: 2, firstCost: 864, packs: 3 });
    expect(page.staleCover).toBe(0);
    expect(page.salesStale).toBe(false);
    expect(page.totals.unpriced).toBe(1);
    expect(page.totals.cost).toBe(tin.cost + page.suppliers[1]!.cost);
    expect(page.totals.p50).toBe(150);
  });

  test("a month that has started is refused, and no forecast says so", async () => {
    const db = await shop();
    await saveForecastRun(db.as(OWNER), run([line("Cake flour 1 kg", 100, 15, "2026-12")]));
    const store = await openShopStore({ db, now: () => new Date("2026-12-07T20:00:00+08:00") });
    expect((await store.monthlyPlan().page("2026-12")).refused).toMatch(/has started/);
    expect((await store.monthlyPlan().page("2027-02")).refused).toMatch(/No forecast/);
    // A month gone by is not "no forecast yet" (review r3 E7).
    expect((await store.monthlyPlan().page("2026-06")).refused).toMatch(/is over/);
  });

  test("the sales imports stopped: a started month is refused by the calendar, an old import is said (review r3 E1)", async () => {
    const db = await shop();
    await saveForecastRun(db.as(OWNER), run([line("Cake flour 1 kg", 100, 15)]));
    await db.as(OWNER).query(`insert into sales_receipts (pos_receipt_id, sold_at) values ('R1', '2026-11-20T18:00:00+08:00')`);
    const mid = await openShopStore({ db, now: () => new Date("2027-01-10T09:00:00+08:00") });
    expect((await mid.monthlyPlan().page("2027-01")).refused).toMatch(/has started/);
    const before = await openShopStore({ db, now: () => new Date("2026-12-07T09:00:00+08:00") });
    expect(await before.monthlyPlan().page("2027-01")).toMatchObject({ refused: null, salesFrom: "2026-11-21", salesStale: true });
  });

  test("past the day the first order should go: it says late and when it arrives (review r3 E2)", async () => {
    const db = await shop();
    await saveForecastRun(db.as(OWNER), run([line("Cake flour 1 kg", 100, 15), line("Round cake tin 8-inch", 40, 10)]));
    const store = await openShopStore({ db, now: () => new Date("2026-12-28T09:00:00+08:00") });
    const page = await store.monthlyPlan().page("2027-01");
    // Alat Bakeri (5 days) was due 27 Dec: ordered on the 28th it comes on 2 Jan. Kilang Tepung (2 days) is still on time.
    expect(page.suppliers.map((s) => [s.name, s.orderBy, s.late, s.arrives])).toEqual([
      ["Alat Bakeri", "2026-12-27", true, "2027-01-02"], ["Kilang Tepung", "2026-12-30", false, null],
    ]);
  });

  test("a Supplier's delivery days changed after the forecast: its safety stock is flagged out of date (review r3 E4)", async () => {
    const db = await shop();
    await saveForecastRun(db.as(OWNER), run([line("Cake flour 1 kg", 100, 15), line("Round cake tin 8-inch", 40, 10)]));
    await db.as(OWNER).query(`update suppliers set lead_days = 10, order_cycle_days = 30 where name = 'Kilang Tepung'`);
    const store = await openShopStore({ db, now: () => new Date("2026-12-07T09:00:00+08:00") });
    const page = await store.monthlyPlan().page("2027-01");
    expect(page.staleCover).toBe(1);
    expect(page.suppliers.find((s) => s.name === "Kilang Tepung")!.buying[0]!.staleCover).toBe(true);
    expect(page.suppliers.find((s) => s.name === "Alat Bakeri")!.buying[0]!.staleCover).toBe(false);
  });

  test("what sells before the 1st beyond the shelf is the gap the daily list fills", async () => {
    const db = await shop();
    // December sells 310 flour against 30 on the shelf: 280 short before 1 Jan.
    await saveForecastRun(db.as(OWNER), run([line("Cake flour 1 kg", 310, 15, "2026-12"), line("Cake flour 1 kg", 100, 15)]));
    const store = await openShopStore({ db, now: () => new Date("2026-12-01T09:00:00+08:00") });
    const page = await store.monthlyPlan().page("2027-01");
    expect(page.gap.items).toBe(1);
    expect(page.gap.units).toBeGreaterThan(200);
    expect(page.suppliers.find((s) => s.name === "Kilang Tepung")!.buying[0]).toMatchObject({ opening: 0, packs: 10 });
  });
});
