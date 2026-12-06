// Ticket real-shop/08: a shop's slow items. Days the shop was open count as 0 when an item did not sell
// (not left out), so a tin sold on 2 of 8 Tuesdays is 0.25 a Tuesday, not 1; days the shop was closed or
// never imported stay missing. Items selling on fewer than 1 in 4 days get a Croston/SBA rate.
// Checked against the sample shop's planted ground truth (sample-shop, ticket 17).
import { describe, expect, test } from "vitest";
import { DEFAULT_SEED, generateSampleShop, type TruthItem } from "../../sample-shop/index.js";
import { demandOver, forecastProduct, retailDemand, type ProductDay } from "../index.js";
import { day } from "./fixtures.js";

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Every day from `from` to `to` (inclusive). */
function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

describe("days the shop was open count as 0", () => {
  // Tuesday 1 Dec 2026; the 8 Tuesdays before it are Nov 24 … Oct 6.
  const TARGET = "2026-12-01";
  const twoOfEight = [day("2026-11-17", null, [[600, 1]]), day("2026-10-20", null, [[700, 1]])];

  test("1 sale on 2 of 8 Tuesdays is 0.25 a Tuesday, not 1", () => {
    const forecast = forecastProduct({ history: twoOfEight, targetDate: TARGET, retail: true, zeroFill: true, missingDates: [] });
    expect(forecast.demand).toBe(0.25);
    // Without the covered days (the old way) only the two selling days count: 1 a Tuesday.
    expect(forecastProduct({ history: twoOfEight, targetDate: TARGET, retail: true }).demand).toBe(1);
  });

  test("a missing day (closed, never imported, out of stock) is left out, not counted as 0", () => {
    const forecast = forecastProduct({ history: twoOfEight, targetDate: TARGET, retail: true, zeroFill: true, missingDates: ["2026-11-24", "2026-10-06"] });
    // 2 sales on the 6 Tuesdays known.
    expect(forecast.demand).toBeCloseTo(2 / 6, 10);
  });

  test("an item selling on fewer than 1 in 4 days gets a Croston/SBA rate, not 0 or 1", () => {
    // One sale every 10 days, on any weekday: never 2 on the same weekday in 8 weeks.
    const history = [0, 10, 20, 30, 40, 50].map((back) => day(addDays(TARGET, -56 + back), null, [[600, 1]]));
    const forecast = forecastProduct({ history, targetDate: TARGET, retail: true, zeroFill: true, missingDates: [] });
    // Croston: size 1 every 56/6 days on average; SBA takes 5% off: 0.95 × 6/56 ≈ 0.102.
    expect(forecast.demand).toBeGreaterThan(0.08);
    expect(forecast.demand).toBeLessThan(0.12);
    expect(forecast.reasons.join(" ")).toMatch(/now and then/);
  });
});

describe("the sample shop's ground truth (ticket 17, checks for ticket 08)", () => {
  const shop = generateSampleShop({ seed: DEFAULT_SEED });
  const truth = (id: TruthItem["id"]) => shop.groundTruth.items.find((t) => t.id === id)! as TruthItem & { planted: any };
  /** product → date → units, and every date with a receipt, read from the generated POS files. */
  const sold = new Map<string, Map<string, number>>();
  const open = new Set<string>();
  for (const file of shop.receiptParts) {
    for (const row of shop.files[file]!.split("\n").slice(1)) {
      if (!row.trim()) continue;
      const [, soldAt, product, quantity] = row.split(",");
      const date = soldAt!.slice(0, 10);
      const q = Number(quantity);
      open.add(date);
      if (!(q > 0)) continue;
      const byDay = sold.get(product!) ?? new Map<string, number>();
      byDay.set(date, (byDay.get(date) ?? 0) + q);
      sold.set(product!, byDay);
    }
  }
  const historyOf = (product: string): ProductDay[] =>
    [...(sold.get(product) ?? [])].map(([date, units]) => day(date, null, [[600, units]]));
  /** Days in the 10 weeks before `target` with no receipt at all: closed (or not in the files). */
  const missingBefore = (target: string) => daysBetween(addDays(target, -70), addDays(target, -1)).filter((d) => !open.has(d));

  test("days.true-zero: rose essence, sold once on 2 of the last 8 Tuesdays → 0.25 a Tuesday", () => {
    const t = truth("days.true-zero");
    const lastTuesday: string = t.planted.lastTuesdays.at(-1);
    const target = addDays(lastTuesday, 7);
    const forecast = forecastProduct({ history: historyOf(t.planted.product), targetDate: target, retail: true, zeroFill: true, missingDates: missingBefore(target) });
    expect(t.observed.lastTuesdaysWithASale).toHaveLength(2);
    expect(forecast.demand).toBe(t.planted.expectedPerTuesday);
    // It sells on Tuesdays only: the other weekdays are true zeros.
    expect(forecastProduct({ history: historyOf(t.planted.product), targetDate: addDays(target, 1), retail: true, zeroFill: true, missingDates: missingBefore(target) }).demand).toBe(0);
  });

  test("days.intermittent-tools: tools selling 0-2 a week get a rate near the planted daily chance, never a daily 0 or 1", () => {
    const t = truth("days.intermittent-tools");
    const asOf = "2026-12-05";
    for (const tool of t.planted.items as { product: string }[]) {
      const model = retailDemand({ history: historyOf(tool.product), asOf, missingDates: missingBefore(asOf) });
      const week = daysBetween(asOf, addDays(asOf, 6)).map((d) => model.on(d));
      for (const d of week) {
        expect(d.mean, tool.product).toBeGreaterThan(0);
        expect(d.mean, tool.product).toBeLessThan(1);
      }
      const perDay = week.reduce((n, d) => n + d.mean, 0) / 7;
      expect(perDay, tool.product).toBeGreaterThan(t.planted.dayChance * 0.5);
      expect(perDay, tool.product).toBeLessThan(t.planted.dayChance * 1.6);
    }
  });

  test("days.closed: the shop's closed days stay missing, so a frequent item's demand is the mean of the open days", () => {
    const closed: string[] = truth("days.closed").planted.dates;
    // CNY 2026: day 1 is Tue 17 Feb, closed. A frequent item (caster sugar) on Tue 24 Feb.
    const target = "2026-02-24";
    expect(closed).toContain("2026-02-17");
    const product = [...sold.keys()].find((p) => /caster sugar/i.test(p))!;
    const tuesdays = [1, 2, 3, 4, 5, 6, 7, 8].map((w) => addDays(target, -7 * w));
    const openTuesdays = tuesdays.filter((d) => !closed.includes(d));
    expect(openTuesdays).toHaveLength(7);
    const units = openTuesdays.map((d) => sold.get(product)!.get(d) ?? 0);
    const forecast = forecastProduct({ history: historyOf(product), targetDate: target, retail: true, zeroFill: true, missingDates: missingBefore(target) });
    expect(forecast.demand).toBeCloseTo(units.reduce((a, b) => a + b, 0) / 7, 10);
  });
});

describe("order up to the 90% quantile of demand over the cover days", () => {
  test("mean items: Σ mean + 1.28 σ", () => {
    // 10 days of mean 5 and variance 8/7: 50 + 1.28 × √(80/7) = 54.327…
    const days = Array.from({ length: 10 }, () => ({ mean: 5, variance: 8 / 7, method: "mean" as const }));
    expect(demandOver(days).level).toBeCloseTo(54.327, 3);
  });

  test("Croston items: the Poisson 90% point of the total", () => {
    // λ = 10 × 0.15 = 1.5: P(X ≤ 2) = 0.809, P(X ≤ 3) = 0.934 → 3.
    const days = Array.from({ length: 10 }, () => ({ mean: 0.15, variance: 0.15, method: "croston" as const }));
    expect(demandOver(days)).toMatchObject({ level: 3, method: "poisson" });
    expect(demandOver(days).mean).toBeCloseTo(1.5, 10);
    expect(demandOver(days.map((d) => ({ ...d, mean: 0, variance: 0 }))).level).toBe(0);
  });
});
