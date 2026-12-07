// Next month on the Reports trend's week and month charts (pic/reports-trend/09): the selection's forecast in RM for
// this month and next from the newest monthly forecast at today's prices, the same month last year, and what the
// Monthly buy plan buys for next month.
import { describe, expect, it } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { saveForecastRun, type ForecastLine } from "../../monthly-forecast/index.js";
import { openShopStore } from "../shop.js";

/** The trend's next month, read the way the Reports page reads it: 1 year to today (7 Dec 2026), one scope. */
async function nextMonthOf(db: Db, scope = "", range = "1y") {
  const store = await openShopStore({ db, now: () => new Date("2026-12-07T20:00:00+08:00"), env: {} });
  return (await store.owner().workspace.reports({ range, scope })).trend.nextMonth;
}

/** Two Suppliers (lead 2 and 5 days), one item each; a third product with no Supplier. */
async function shop(): Promise<Db> {
  const db = await openDb();
  const o = db.as(OWNER);
  const [a] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('Kilang Tepung', '60100000101', 2, 7) returning id`);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('Alat Bakeri', '60100000102', 5, 14) returning id`);
  const item = async (name: string, supplier: number, pack: number, category: string) => {
    const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit, pack_size, default_supplier_id) values ($1, 'pcs', $2, $3) returning id`, [name, pack, supplier]);
    await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack, pack_label) values ($1, $2, array[$3], $4, 'carton')`, [supplier, i!.id, name, pack]);
    await o.query(`insert into products (name, price, category, stock_item_id, stock_started_on) values ($1, 5, $2, $3, '2026-11-01')`, [name, category, i!.id]);
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 4, '2026-11-20')`, [supplier, i!.id]);
  };
  await item("Cake flour 1 kg", a!.id, 12, "Flour");
  await item("Round cake tin 8-inch", b!.id, 24, "Tins");
  await o.query(`insert into products (name, price, category) values ('Piping bags 100 pcs', 12, 'Tools')`);
  // January 2026: 3 flour at RM 5 and 1 piping bag pack at RM 12.
  const [r] = await o.query<{ id: number }>(`insert into sales_receipts (pos_receipt_id, sold_at) values ('LY1', '2026-01-15T10:00:00+08:00') returning id`);
  await o.query(`insert into sales_lines (receipt_id, product_id, quantity, unit_price) select $1, id, 3, 5 from products where name = 'Cake flour 1 kg'`, [r!.id]);
  await o.query(`insert into sales_lines (receipt_id, product_id, quantity, unit_price) select $1, id, 1, 12 from products where name = 'Piping bags 100 pcs'`, [r!.id]);
  return db;
}

const line = (product: string, p50: number, month: string): ForecastLine => ({
  product, month, p50, retailP50: p50 / 2, safetyStock: 5, orderUpTo: p50 / 2 + 5, serviceLevel: 0.95, why: `expect ${p50}`,
});
const run = (lines: ForecastLine[]) => ({
  asOf: "2026-12-04", source: "test", method: {}, lines, backtest: { scores: { "test h=1.0": { blend: 0.2442 } } },
});

describe("next month on the trend's week and month charts", () => {
  it("without a forecast: no run, nothing to draw, last year's month still told", async () => {
    const db = await shop();
    expect(await nextMonthOf(db)).toEqual({
      month: "2027-01", run: null, thisMonth: null, next: null, lastYear: 27, materials: null,
    });
  });

  it("the selection's RM at today's prices: this month from its own forecast, else next month's pro rata; and the materials", async () => {
    const db = await shop();
    await saveForecastRun(db.as(OWNER), run([
      line("Cake flour 1 kg", 100, "2026-12"), line("Cake flour 1 kg", 120, "2027-01"),
      line("Round cake tin 8-inch", 40, "2027-01"), line("Piping bags 100 pcs", 10, "2027-01"),
    ]));
    const all = (await nextMonthOf(db))!;
    expect(all).toMatchObject({ month: "2027-01", run: { asOf: "2026-12-04", wape: 0.2442 }, lastYear: 27 });
    // January: 120 × 5 + 40 × 5 + 10 × 12. December: flour's own 100 × 5, the others January's (both months 31 days).
    expect(all.next).toBe(920);
    expect(all.thisMonth).toBe(820);
    expect(all.materials).toMatchObject({ suppliers: 2, orderBy: "2026-12-27", supplier: "Alat Bakeri", leadDays: 5, late: false });
    expect(all.materials!.items).toBeGreaterThan(0);

    const flour = await nextMonthOf(db, "category:Flour");
    expect(flour).toMatchObject({ next: 600, thisMonth: 500, lastYear: 15, materials: { suppliers: 1, supplier: "Kilang Tepung", orderBy: "2026-12-30" } });
    // 1 month has no week or month chart: nothing is read for it.
    expect(await nextMonthOf(db, "", "1m")).toBeNull();
  });
});
