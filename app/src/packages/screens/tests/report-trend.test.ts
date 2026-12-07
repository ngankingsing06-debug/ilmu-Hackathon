// The Reports trend's data (seam 2 of the trend build, 2026-12-07), on the sample shop loaded as the judges see it:
// each day split into trade orders and shop customers by the sales package's rule (marked by the POS, or more than
// 15 products on one receipt), the big receipts that explain a high day, revenue per category, and 8 weeks of
// history for the forecast. The expected numbers are counted here straight from the generated receipts CSV, the way
// the design boards were (scratchpad agg4.py for result/prototypes/reports-trend/data.js).
import { describe, expect, it } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { loadSampleShopForJudges } from "../shop-story.js";
import { openShopStore } from "../shop.js";

const NOW = () => new Date("2026-12-07T05:12:00Z");
const sum = <T>(rows: T[], f: (row: T) => number) => rows.reduce((total, row) => total + f(row), 0);
const TRADE = /^(trade|wholesale|borong|b2b|批发)$/i;

function csvRows(text: string): Record<string, string>[] {
  const [head, ...lines] = text.split(/\r?\n/).filter(Boolean);
  const cells = (line: string) => [...line.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1]!.replace(/^"|"$/g, "").replace(/""/g, '"')).slice(0, -1);
  const names = cells(head!);
  return lines.map((line) => Object.fromEntries(cells(line).map((v, i) => [names[i], v])));
}

/** Per day of 10 Nov – 7 Dec from the CSV: net revenue, sale receipts, trade receipts and the unmarked ones, big receipts. */
function fromCsv() {
  const csv = generateSampleShop({ seed: DEFAULT_SEED }).files["receipts/receipts-2026-05-01_to_2026-12-04.csv"]!;
  const days = new Map<string, { revenue: number; receipts: number; trade: number; unmarked: number; tradeRevenue: number; big: number; bigTrade: number }>();
  const receipts = new Map<string, { date: string; marked: boolean; products: Set<string>; value: number; sold: number }>();
  for (const row of csvRows(csv)) {
    const date = row.sold_at!.slice(0, 10);
    if (date < "2026-11-10") continue;
    const q = Number(row.quantity), value = q * Number(row.unit_price);
    const r = receipts.get(row.receipt_id!) ?? { date, marked: false, products: new Set<string>(), value: 0, sold: 0 };
    r.value += value;
    if (q > 0) { r.products.add(row.product!); r.sold += value; }
    if (TRADE.test((row.customer_type ?? "").trim())) r.marked = true;
    receipts.set(row.receipt_id!, r);
  }
  for (const r of receipts.values()) {
    const d = days.get(r.date) ?? { revenue: 0, receipts: 0, trade: 0, unmarked: 0, tradeRevenue: 0, big: 0, bigTrade: 0 };
    const trade = r.marked || r.products.size > 15;
    d.revenue += r.value;
    if (r.products.size) d.receipts++;
    if (trade) { d.tradeRevenue += r.value; if (r.products.size) { d.trade++; if (!r.marked) d.unmarked++; } }
    if (r.sold >= 1000) { d.big++; if (trade) d.bigTrade++; }
    days.set(r.date, d);
  }
  return days;
}

describe("the Reports trend on the sample shop", () => {
  it("splits trade orders from shop customers and keeps 8 weeks of history", { timeout: 240_000 }, async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: NOW, env: {} });
    await loadSampleShopForJudges(store, db, { receipts: "recent" });
    const report = await store.owner().workspace.reports(28);
    const { trend } = report;
    const expected = fromCsv();

    expect(trend.today).toBe("2026-12-07");
    // 8–14 Dec fall in Christmas's selling weeks (4–24 Dec); last year's and the 12 weeks before them, less
    // Deepavali 2025's weeks (29 Sep – 19 Oct), are read so the chart can say how they ran.
    expect(trend.festival).toMatchObject({ name: "Christmas", from: "2026-12-04", to: "2026-12-24", lastYear: { from: "2025-12-04", to: "2025-12-24" } });
    expect(trend.festival!.lastYear!.normal).toContain("2025-11-01");
    expect(trend.festival!.lastYear!.normal).not.toContain("2025-10-01");
    expect(trend.from <= trend.festival!.lastYear!.normal[0]!).toBe(true);
    expect(trend.from <= "2026-10-12").toBe(true); // the forecast's 8 weeks before today
    expect(trend.days.some((d) => d.date < "2026-10-13")).toBe(true);
    const days = trend.days.filter((d) => d.date >= "2026-11-10");
    expect(days.map((d) => d.date)).toEqual([...expected.keys()].sort()); // the POS export ends on Fri 4 Dec

    for (const d of days) {
      const e = expected.get(d.date)!;
      // Net of refunds; a refund-only receipt is not a receipt.
      expect(d.revenue, d.date).toBeCloseTo(e.revenue, 2);
      expect(d.receipts, d.date).toBe(e.receipts);
      expect(d.tradeReceipts, d.date).toBe(e.trade);
      expect(d.unmarkedTrade, d.date).toBe(e.unmarked);
      expect(d.tradeRevenue, d.date).toBeCloseTo(e.tradeRevenue, 2);
      expect({ big: d.bigReceipts, bigTrade: d.bigTrade }, d.date).toEqual({ big: e.big, bigTrade: e.bigTrade });
      expect(d.largest).toBeGreaterThan(0);
    }
    // The Sales report counts receipts the same way.
    expect(sum(report.daily, (d) => d.receipts)).toBe(sum(days, (d) => d.receipts));
    // The POS left some trade orders unmarked: the 15-product rule found them.
    expect(sum(days, (d) => d.unmarkedTrade)).toBeGreaterThan(0);
    expect(sum(days, (d) => d.unmarkedTrade)).toBeLessThan(sum(days, (d) => d.tradeReceipts));

    // Revenue per category adds up to the day.
    const day = days.reduce((a, b) => (b.revenue > a.revenue ? b : a));
    const cats = trend.categories.filter((c) => c.date === day.date);
    expect(sum(cats, (c) => c.revenue)).toBeCloseTo(day.revenue, 2);
    expect(sum(cats, (c) => c.tradeRevenue)).toBeCloseTo(day.tradeRevenue, 2);

    // A category scope: its days only; a day with an import and no sale in it is 0, not missing.
    const category = cats.filter((c) => c.category).sort((a, b) => b.revenue - a.revenue)[0]!;
    const scoped = await store.owner().workspace.reports({ days: "28", scope: "category:" + category.category });
    expect(scoped.trend.days.find((d) => d.date === day.date)!.revenue).toBeCloseTo(category.revenue, 2);
    expect(scoped.trend.days.filter((d) => d.date >= "2026-11-10").length).toBe(days.length);

    // A range that ends before the last import still says the POS is imported to Fri 4 Dec (review app r1 important 1).
    const lastMonth = await store.owner().workspace.reports({ range: "last-month" });
    expect(lastMonth.period.to).toBe("2026-11-30");
    expect(lastMonth.trend.importedTo).toBe("2026-12-04");
    expect(lastMonth.trend.covered.some((c) => c.from <= "2026-11-30" && c.to >= "2026-11-01")).toBe(true);

    // A refund of a trade order is trade: it lowers the trade revenue, not the shop's (review app r2 nit 14).
    const o = db.as(OWNER);
    const [order] = await o.query<{ id: number; product: number }>(
      `select r.id, l.product_id as product from sales_receipts r join sales_lines l on l.receipt_id = r.id
       where r.trade = 'marked' and (r.sold_at at time zone 'Asia/Kuala_Lumpur')::date = $1 limit 1`, [day.date]);
    const [refund] = await o.query<{ id: number }>(
      `insert into sales_receipts (pos_receipt_id, sold_at) values ('TEST-REFUND-1', $1::date + time '12:00' at time zone 'Asia/Kuala_Lumpur') returning id`, [day.date]);
    await o.query(`insert into sales_lines (receipt_id, product_id, quantity, unit_price, refund_of_receipt_id) values ($1, $2, -1, 100, $3)`,
      [refund!.id, order!.product, order!.id]);
    const after = (await store.owner().workspace.reports(28)).trend.days.find((d) => d.date === day.date)!;
    expect(after.revenue).toBeCloseTo(day.revenue - 100, 2);
    expect(after.tradeRevenue).toBeCloseTo(day.tradeRevenue - 100, 2);
    expect(after.receipts).toBe(day.receipts);
    await store.close();
  });
});
