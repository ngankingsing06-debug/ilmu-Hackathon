// Ticket real-shop/16: festival stock without waste. Two years of synthetic history whose uplift and trend
// are worked by hand from the dates in festival-dates (CNY 2026 = 17 Feb, CNY 2027 = 6 Feb; every
// festival's selling window left out of the normal weeks).
import { describe, expect, test } from "vitest";
import { sellingWindows } from "../../festival-dates/index.js";
import { explainItem, fill, itemKind, noKits, PHRASES, planFestivalOrder, predictFestivalDemand, type ItemSales } from "../index.js";

const WINDOWS = sellingWindows(2024, 2027).map((w) => ({ from: w.from, to: w.to }));
const CNY_2026 = { from: "2026-01-06", to: "2026-02-16" };
const CNY_2027 = { from: "2026-12-26", to: "2027-02-05" };
const AS_OF = "2026-12-05";
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Every day from 1 Dec 2024 to 4 Dec 2026 is known; `units(date)` sold on it. */
function series(id: number, name: string, category: string, units: (date: string, weekday: number) => number): ItemSales {
  const days = new Map<string, number>();
  for (let d = "2024-12-01"; d < AS_OF; d = addDays(d, 1)) days.set(d, units(d, new Date(`${d}T00:00:00Z`).getUTCDay()));
  return { id, name, category, days };
}
const inCny2026 = (d: string) => d >= CNY_2026.from && d <= CNY_2026.to;
/** Other festivals' windows in the weeks these figures read: Christmas 2025 (4–24 Dec) and Deepavali 2026 (18 Oct – 7 Nov). */
const otherFestival = (d: string) => (d >= "2025-12-04" && d <= "2025-12-24") || (d >= "2026-10-18" && d <= "2026-11-07");
/**
 * Normal level last year, the window's level, and this year's level (from 17 Feb 2026, after CNY); other
 * festivals sell half as much again, so counting their weeks as normal would show.
 */
const levels = (normal: number, window: number, now: number) => (d: string) =>
  (inCny2026(d) ? window : d > CNY_2026.to ? now : normal) * (otherFestival(d) ? 1.5 : 1);

const butter = series(1, "Butter 250 g", "Butter and fats", levels(10, 27, 10.8));
const mould = series(2, "Pineapple tart mould", "Tools", levels(2, 10, 2.16));
const jam = series(3, "Pineapple jam 500 g", "Fillings", levels(6, 24, 6.48));
/** One a week (Mondays) normally, three a Monday in the window: too few to judge alone. */
const rare = series(4, "Kaya 500 g", "Fillings", (d, w) => (w !== 1 ? 0 : inCny2026(d) ? 3 : d > CNY_2026.to ? 1.08 : 1));
/** Sold only in CNY weeks. */
const jar = series(5, "CNY cookie jar (print)", "Festive packaging", (d) => (inCny2026(d) ? 4 : 0));

const predict = (overrides: Partial<Parameters<typeof predictFestivalDemand>[0]> = {}) =>
  predictFestivalDemand({
    festival: "CNY", thisYear: CNY_2027, lastYear: CNY_2026, festivalWindows: WINDOWS, asOf: AS_OF,
    items: [butter, mould, jam, rare, jar], ownerUplift: () => null, kitDemand: noKits, ...overrides,
  });
const byName = (items: ReturnType<typeof predict>["items"], name: string) => items.find((i) => i.name === name)!;

describe("uplift and trend per item, from two years of history", () => {
  test("butter: ×2.7 last CNY, +8% on last year: 10 × 2.7 × 1.08 × 42 days = 1,224.72", () => {
    const { inHistory, items } = predict();
    expect(inHistory).toBe(true);
    const b = byName(items, "Butter 250 g");
    expect(b.source).toBe("item");
    expect(b.base).toBeCloseTo(10, 9);
    expect(b.uplift).toBeCloseTo(2.7, 9);
    expect(b.trendSource).toBe("item");
    expect(b.trend).toBeCloseTo(1.08, 9);
    expect(b.days).toBe(42);
    expect(b.expected).toBeCloseTo(1224.72, 6);
    expect(b.after).toBeCloseTo(10.8, 9);
  });

  test("the tart mould: ×5, +8% on its own 108 paired days (216 lines last year: mostly its own)", () => {
    const m = byName(predict().items, "Pineapple tart mould");
    expect([m.source, m.trendSource]).toEqual(["item", "item"]);
    expect(m.uplift).toBeCloseTo(5, 9);
    expect(m.trend).toBeCloseTo(1.08, 9);
    expect(m.expected).toBeCloseTo(2 * 5 * 1.08 * 42, 6);
  });

  test("a sparse item takes its category's uplift and trend: Fillings sold 171/43 × normal", () => {
    const r = byName(predict().items, "Kaya 500 g");
    // Category = jam + kaya. Window: Mondays 24 + 3, other days 24 → (27 + 6 × 24) / 7 = 171/7 a day.
    // Normal weeks: Mondays 6 + 1, other days 6 → 43/7. Uplift 171/43; the kaya's own normal day 1/7.
    expect(r.source).toBe("category");
    expect(r.uplift).toBeCloseTo(171 / 43, 9);
    expect(r.base).toBeCloseTo(1 / 7, 9);
    expect(r.trendSource).toBe("category");
    expect(r.trend).toBeCloseTo(1.08, 9);
    // 1/7 × 171/43 × 1.08 × 42 = 6 × 171 × 1.08 / 43 = 25.769…
    expect(r.expected).toBeCloseTo((6 * 171 * 1.08) / 43, 6);
  });

  test("a festival-only jar: no uplift, last year's window rate × the shop's trend: 4 × 1.08 × 42 = 181.44", () => {
    const j = byName(predict().items, "CNY cookie jar (print)");
    expect(j.source).toBe("festival-only");
    expect(j.uplift).toBeNull();
    expect(j.lastYearSold).toBe(4 * 42);
    // Its own and its category's weeks sold nothing: the whole shop's trend (every series +8%).
    expect(j.trendSource).toBe("shop");
    expect(j.trend).toBeCloseTo(1.08, 9);
    expect(j.expected).toBeCloseTo(181.44, 6);
  });

  test("Festival Kits' expected sales are added on top (a plain input, 0 until ticket 15)", () => {
    const b = byName(predict({ kitDemand: (id, window) => (id === 1 && window.from === CNY_2027.from ? 60 : 0) }).items, "Butter 250 g");
    expect(b.kits).toBe(60);
    expect(b.expected).toBeCloseTo(1224.72 + 60, 6);
  });
});

describe("without last year's festival in the history, the Owner's uplift, labelled", () => {
  const recentOnly = (s: ItemSales): ItemSales => ({ ...s, days: new Map([...s.days].filter(([d]) => d >= "2026-09-01")) });

  test("jam gets the Owner's ×1.8 for its category; tools have no answer and stay normal; both say why", () => {
    const { inHistory, items } = predict({
      items: [recentOnly(jam), recentOnly(mould)],
      ownerUplift: (category) => (category === "Fillings" ? 1.8 : null),
    });
    expect(inHistory).toBe(false);
    const j = byName(items, "Pineapple jam 500 g");
    expect([j.source, j.uplift, j.trend, j.trendSource]).toEqual(["owner", 1.8, 1, "recent"]);
    // Recent normal weeks: 6.48 a day. 6.48 × 1.8 × 42 = 489.888.
    expect(j.base).toBeCloseTo(6.48, 9);
    expect(j.expected).toBeCloseTo(489.888, 6);
    const m = byName(items, "Pineapple tart mould");
    expect([m.source, m.uplift]).toEqual(["none", 1]);

    const order = planFestivalOrder({ kind: "all-year", from: "2026-12-06", arrives: "2026-12-09", lead: 3, window: CNY_2027, demandOn: () => ({ mean: j.daily, variance: 0 }), shelfDays: null, price: null, cost: null, stock: 0, onOrder: 0, packSize: 1 });
    const ctx = { festival: "CNY", unit: "pcs", from: CNY_2027.from, until: CNY_2027.to, shelfDays: null, packSize: 1 };
    // The order covers 6 Dec – 5 Feb (62 days × 11.664 = 723.2): 233.3 of it before the window.
    expect(explainItem(j, order, ctx).text).toMatch(/^CNY is not in your sales history: your ×1\.8 uplift for Fillings\. Expect about 490 pcs from Sat 26 Dec to Fri 5 Feb\. About 233 pcs more sell before then\. No cost on record: 90% sure\./);
    expect(explainItem(m, order, ctx).text).toMatch(/^CNY is not in your sales history and has no uplift: normal weeks\./);
  });

  test("last year's window counts only when at least half of its days were imported", () => {
    const late = (s: ItemSales): ItemSales => ({ ...s, days: new Map([...s.days].filter(([d]) => d >= "2026-01-30")) });
    expect(predict({ items: [late(butter)] }).inHistory).toBe(false);
    const half = (s: ItemSales): ItemSales => ({ ...s, days: new Map([...s.days].filter(([d]) => d >= "2026-01-27")) });
    expect(predict({ items: [half(butter)] }).inHistory).toBe(true);
  });
});

describe("the order per item kind (newsvendor), less stock and stock on order", () => {
  test("butter (60 days' shelf life) never beyond what sells before it goes off; the rest comes as a top-up", () => {
    // Season buy opened 21 Nov, arriving 24 Nov: it must sell by 22 Jan (24 Nov + 59 days).
    const order = planFestivalOrder({
      kind: itemKind({ festivalOnly: false, shelfDays: 60 }), from: "2026-11-21", arrives: "2026-11-24", lead: 3, window: CNY_2027,
      demandOn: (d) => (d < CNY_2027.from ? { mean: 10.8, variance: 4 } : d <= CNY_2027.to ? { mean: 29.16, variance: 9 } : { mean: 10.8, variance: 4 }),
      shelfDays: 60, price: 12, cost: 9.48, stock: 80, onOrder: 0, packSize: 40,
    });
    expect(order.kind).toBe("perishable");
    // Critical ratio: (12 − 9.48) / (2.52 + 9.48 × 10%) = 0.7266.
    expect(order.level).toBeCloseTo(2.52 / 3.468, 9);
    // Sells by 22 Jan: 35 days × 10.8 + 28 days × 29.16 = 1,194.48.
    expect(order.shelfUntil).toBe("2027-01-22");
    expect(order.shelfCap).toBeCloseTo(1194.48, 6);
    expect(order.median).toBeCloseTo(378 + 1224.72, 6);
    expect(order.target).toBeGreaterThan(order.shelfCap!);
    expect(order.capped).toBe(true);
    // 1,194.48 − 80 = 1,114.48 → 28 cartons of 40 would be 1,200 on hand: one carton less.
    expect([order.orderPacks, order.orderUnits]).toEqual([27, 1080]);
    expect(80 + order.orderUnits).toBeLessThanOrEqual(order.shelfCap!);
    expect(order.topUp).toMatchObject({ orderOn: "2027-01-20", arrives: "2027-01-23" });
    expect(order.topUp!.quantity).toBeCloseTo(order.target - 1194.48, 6);
  });

  test("butter bought for the window alone sells within 60 days: no cap, no top-up", () => {
    const order = planFestivalOrder({
      kind: "perishable", from: "2026-12-26", arrives: "2026-12-26", lead: 3, window: CNY_2027,
      demandOn: (d) => (d <= CNY_2027.to ? { mean: 29.16, variance: 9 } : { mean: 10.8, variance: 4 }),
      shelfDays: 60, price: 12, cost: 9.48, stock: 0, onOrder: 0, packSize: 40,
    });
    expect([order.capped, order.topUp]).toEqual([false, null]);
    expect(order.orderUnits).toBeLessThanOrEqual(order.shelfCap!);
  });

  test("a festival-only jar starts below the season's median, with a top-up planned mid-window", () => {
    // Price 3.50, cost 1.925, leftover 30% of cost: ratio 1.575 / (1.575 + 1.3475) = 0.539.
    const order = planFestivalOrder({
      kind: itemKind({ festivalOnly: true, shelfDays: null }), from: "2026-12-06", arrives: "2026-12-09", lead: 3, window: CNY_2027,
      demandOn: (d) => (d >= CNY_2027.from && d <= CNY_2027.to ? { mean: 4.32, variance: 4 } : { mean: 0, variance: 0 }),
      shelfDays: null, price: 3.5, cost: 1.925, stock: 10, onOrder: 20, packSize: 1,
    });
    expect(order.kind).toBe("festival-only");
    expect(order.level).toBeCloseTo(1.575 / 2.9225, 9);
    expect(order.median).toBeCloseTo(181.44, 6);
    expect(order.first).toBeLessThan(order.median);
    // First half: 26 Dec – 15 Jan, 21 days × 4.32 = 90.72 (variance 84) at the ratio's point.
    expect(order.first).toBeGreaterThan(90.72);
    expect(order.first).toBeLessThan(90.72 + 0.2 * Math.sqrt(84));
    expect(order.topUp).toMatchObject({ orderOn: "2027-01-13", arrives: "2027-01-16" });
    expect(order.topUp!.quantity).toBeCloseTo(order.target - order.first, 9);
    // Less the 10 in stock and 20 on order.
    expect(order.orderNow).toBeCloseTo(order.first - 30, 9);
    expect(order.orderUnits).toBe(Math.ceil(order.first - 30));
  });

  test("a tart mould (all year, keeps) may lean above the median: one order, no top-up", () => {
    const order = planFestivalOrder({
      kind: itemKind({ festivalOnly: false, shelfDays: null }), from: "2026-12-06", arrives: "2026-12-09", lead: 3, window: CNY_2027,
      demandOn: (d) => (d >= CNY_2027.from && d <= CNY_2027.to ? { mean: 10.8, variance: 6 } : { mean: 2.16, variance: 2 }),
      shelfDays: null, price: 7.9, cost: 4.74, stock: 24, onOrder: 0, packSize: 12,
    });
    expect(order.kind).toBe("all-year");
    expect(order.level).toBeCloseTo(3.16 / 3.634, 9);
    expect(order.target).toBeGreaterThan(order.median);
    expect(order.first).toBe(order.target);
    expect(order.topUp).toBeNull();
    expect(order.orderUnits).toBe(12 * Math.ceil((order.target - 24) / 12));
  });

  test("each item gets one plain line from the templates", () => {
    const { items } = predict();
    const b = byName(items, "Butter 250 g");
    const order = planFestivalOrder({ kind: "perishable", from: "2026-12-06", arrives: "2026-12-09", lead: 3, window: CNY_2027, demandOn: (d) => (d < CNY_2027.from ? { mean: 10.8, variance: 4 } : d <= CNY_2027.to ? { mean: b.daily, variance: b.dailyVariance } : { mean: b.after, variance: 4 }), shelfDays: 60, price: 12, cost: 9.48, stock: 0, onOrder: 0, packSize: 40 });
    const line = explainItem(b, order, { festival: "CNY", unit: "pcs", from: CNY_2027.from, until: CNY_2027.to, shelfDays: 60, packSize: 40 });
    // 6–25 Dec: 20 × 10.8 = 216 before the window.
    expect(line.text).toMatch(/^Last CNY it sold 2\.7× its normal weeks\. Sales are \+8% on last year\. Expect about 1225 pcs from Sat 26 Dec to Fri 5 Feb\. About 216 pcs more sell before then\. /);
    expect(line.text).not.toMatch(/\n|\{/);
    expect(line.phrases.map((p) => fill(p.key, p.values)).join(" ")).toBe(line.text);
  });
});

describe("the line templates", () => {
  test("every phrase explainItem can say is listed in PHRASES (the screens translate that list)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../lib/explain.ts", import.meta.url), "utf8");
    const said = [...source.matchAll(/\bsay\("([^"]+)"/g)].map((m) => m[1]);
    expect(said.length).toBeGreaterThan(10);
    expect([...new Set(said)].sort()).toEqual([...PHRASES].sort());
  });
});
