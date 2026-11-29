import { expect, test } from "vitest";
import { forecastProduct, type ProductDay } from "../index.js";

// Review finding 12: "the last 4 same weekdays" are the last 4 calendar weeks, not the last 4 rows
// of history. Target Tuesday 1 Dec 2026; there is no row for Tuesday 17 Nov (week 2).
// Sell-out day: 40 baked, 20 sold at 09:00 and the last 20 at 10:00 (early: closing is 20:00).
const soldOutEarly = (date: string): ProductDay => ({
  date,
  produced: 40,
  sales: [
    { minute: 540, quantity: 20 },
    { minute: 600, quantity: 20 },
  ],
});
// Ordinary day: 50 baked, 20 sold at 09:00 and 20 at 18:00, so half the day's sales are gone by 10:00.
const ordinary = (date: string): ProductDay => ({
  date,
  produced: 50,
  sales: [
    { minute: 540, quantity: 20 },
    { minute: 1080, quantity: 20 },
  ],
});

test("a missing week does not pull an older week into the 'last 4 same weekdays'", () => {
  const history = [
    soldOutEarly("2026-11-24"), // week 1
    // week 2 (17 Nov): no row
    soldOutEarly("2026-11-10"), // week 3
    ordinary("2026-11-03"), // week 4
    soldOutEarly("2026-10-27"), // week 5: outside the last 4 calendar weeks
  ];
  const f = forecastProduct({ history, targetDate: "2026-12-01" });

  // Weeks 1, 3 and 4 are the evidence: 2 early Sell-outs out of 3, so the plan is not raised.
  expect(f.earlySellOuts).toEqual({ count: 2, of: 3 });
  // Usual production = median(40, 40, 50) = 40. Demand is higher (median of 80, 80, 40, 80 = 80,
  // × trend 0.8 = 64: 40 sold in the last 14 days against 80 in the 14 before, capped at 0.8),
  // but without 3 early Sell-outs the plan stays at usual production: 40.
  expect(f.planned).toBe(40);
});
