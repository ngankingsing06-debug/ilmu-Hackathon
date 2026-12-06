// Ticket 17's ground truth for ticket 16 (demand.festival-uplift, demand.trend, stock.shelf-life), checked
// on the generated sample shop's receipts. The planted uplift (uplift × traffic) is how often home bakers and
// walk-ins buy an item in the CNY weeks, so it is compared on those receipts (trade receipts left out:
// cartons on a buyer's own cycle); the trend and the shelf cap use every receipt, as the shop's forecast does.
import { describe, expect, test } from "vitest";
import { sellingWindows } from "../../festival-dates/index.js";
import { DEFAULT_SEED, generateSampleShop, type TruthItem } from "../../sample-shop/index.js";
import { itemKind, planFestivalOrder, predictFestivalDemand, type ItemSales } from "../index.js";

const sample = generateSampleShop({ seed: DEFAULT_SEED });
const truth = (id: TruthItem["id"]) => sample.groundTruth.items.find((t) => t.id === id)! as TruthItem & { planted: any };
const rows = sample.receiptParts.flatMap((f) => sample.files[f]!.split("\n").slice(1).filter(Boolean)).map((r) => r.split(","));
const linesOn = new Map<string, number>();
for (const r of rows) linesOn.set(r[0]!, (linesOn.get(r[0]!) ?? 0) + 1);
const isTrade = (r: string[]) => r[5] === "trade" || linesOn.get(r[0]!)! > 15;
const open = new Set(rows.map((r) => r[1]!.slice(0, 10)));
const stockOuts = truth("days.stock-out").planted.days as { product: string; date: string }[];

/** Units and purchase lines per product per open day (0 when none; stock-out days unknown). */
function series(keep: (r: string[]) => boolean): ItemSales[] {
  const units = new Map<string, Map<string, number>>();
  const lines = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const q = Number(r[3]);
    if (!(q > 0) || !keep(r)) continue;
    const d = r[1]!.slice(0, 10);
    for (const [m, x] of [[units, q], [lines, 1]] as const) {
      const p = m.get(r[2]!) ?? new Map<string, number>();
      p.set(d, (p.get(d) ?? 0) + x);
      m.set(r[2]!, p);
    }
  }
  return sample.products.map((p, i) => {
    const out = new Set(stockOuts.filter((s) => s.product === p.name).map((s) => s.date));
    const days = new Map<string, number>();
    const perDay = new Map<string, number>();
    for (const d of open) {
      if (out.has(d)) continue;
      days.set(d, units.get(p.name)?.get(d) ?? 0);
      perDay.set(d, lines.get(p.name)?.get(d) ?? 0);
    }
    return { id: i, name: p.name, category: p.category, days, lines: perDay };
  });
}

const CNY_2026 = { from: "2026-01-06", to: "2026-02-16" };
const CNY_2027 = { from: "2026-12-26", to: "2027-02-05" };
const predict = (items: ItemSales[]) => predictFestivalDemand({
  festival: "CNY", thisYear: CNY_2027, lastYear: CNY_2026, festivalWindows: sellingWindows(2024, 2027), asOf: "2026-12-05", items, ownerUplift: () => null,
});

describe("the sample shop's ground truth for festival stock", () => {
  test("demand.trend: the shop's sales are up about the planted 8% a year", () => {
    expect(truth("demand.trend").planted.growthPerYear).toBe(0.08);
    const { shopTrend } = predict(series(() => true));
    expect(shopTrend).toBeGreaterThan(1.05);
    expect(shopTrend).toBeLessThan(1.11);
  });

  test("demand.festival-uplift: each clean CNY item with enough sales of its own sells about uplift × traffic more", () => {
    const planted = (truth("demand.festival-uplift").planted.items as { product: string; festival: string; unitsMultiplier: number; cleanForTesting: boolean }[])
      .filter((i) => i.festival === "cny" && i.cleanForTesting);
    const { items } = predict(series((r) => !isTrade(r)));
    const ratios = planted.flatMap((p) => {
      const got = items.find((i) => i.name === p.product)!;
      return got.source === "item" ? [{ product: p.product, ratio: got.uplift! / p.unitsMultiplier }] : [];
    });
    // Butter (×2 uplift × 1.35 traffic), tapioca, jam, lotus paste, nuts and the 500 ml cookie jar: enough sales to judge alone.
    expect(ratios.length).toBeGreaterThanOrEqual(8);
    expect(ratios.map((r) => r.product)).toContain("SMP-Lembu Emas Unsalted butter 250 g");
    // One festival's weeks are noisy (the normal weeks of Nov 2025 ran low): each within 25% below to 45%
    // above, and the middle one within 10% below to 25% above.
    for (const r of ratios) {
      expect(r.ratio, r.product).toBeGreaterThan(0.75);
      expect(r.ratio, r.product).toBeLessThan(1.45);
    }
    const middle = ratios.map((r) => r.ratio).sort((a, b) => a - b)[Math.floor(ratios.length / 2)]!;
    expect(middle).toBeGreaterThan(0.9);
    expect(middle).toBeLessThan(1.25);
    // Items sold only at CNY are not given an uplift: the tart box.
    const festivalOnly = (truth("demand.festival-uplift").planted.festivalOnly as { product: string; festival: string }[]).filter((f) => f.festival === "cny");
    for (const f of festivalOnly) expect(items.find((i) => i.name === f.product)!.source).toBe("festival-only");
  });

  test("stock.shelf-life: the CNY order for butter (60 days) never passes what sells before it goes off", () => {
    const butter = (truth("stock.shelf-life").planted.items as { product: string; shelfLifeDays: number }[]).find((i) => /Lembu Emas Unsalted butter 250 g/.test(i.product))!;
    expect(butter.shelfLifeDays).toBe(60);
    const d = predict(series(() => true)).items.find((i) => i.name === butter.product)!;
    // A season buy opened on any day from early November to the window's start, with any stock on hand.
    for (const from of ["2026-11-05", "2026-11-20", "2026-12-06", "2026-12-20"]) {
      for (const stock of [0, 200, 900]) {
        const order = planFestivalOrder({
          kind: itemKind({ festivalOnly: false, shelfDays: butter.shelfLifeDays }), from, arrives: from, lead: 2, window: CNY_2027,
          demandOn: (day) => (day >= CNY_2027.from && day <= CNY_2027.to ? { mean: d.daily, variance: d.dailyVariance } : { mean: d.after, variance: d.after * 4 }),
          shelfDays: butter.shelfLifeDays, price: 12.9, cost: 10.19, stock, onOrder: 0, packSize: 40,
        });
        expect(stock + order.orderUnits, `${from}, ${stock} in stock`).toBeLessThanOrEqual(order.shelfCap! + 1e-9);
      }
    }
  });
});
