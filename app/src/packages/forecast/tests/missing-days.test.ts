// A day whose POS sales were never imported is unknown, not a day that sold nothing (review round 6, I-8).
import { describe, expect, test } from "vitest";
import { forecastProduct, type ProductDay } from "../index.js";

const TARGET = "2026-12-29"; // a Tuesday
const dayBefore = (n: number) => new Date(Date.parse(`${TARGET}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** 100 baked and 100 sold (at 12:00, never sold out before closing) on each of the 56 days before the target. */
function steadyDays(): ProductDay[] {
  return Array.from({ length: 56 }, (_, i) => ({ date: dayBefore(i + 1), produced: 100, sales: [{ minute: 12 * 60, quantity: 99 }, { minute: 19 * 60 + 59, quantity: 1 }] }));
}

describe("days without POS sales", () => {
  test("a day in the trend window with no import does not pull the trend down", () => {
    const missing = dayBefore(3);
    const history = steadyDays().filter((d) => d.date !== missing);
    const plan = forecastProduct({ history, targetDate: TARGET, missingDates: [missing] });
    expect(plan.trendFactor).toBe(1);
    expect(plan.planned).toBe(100);
  });

  test("a same weekday that was baked but never imported is left out of the median, and the reason says so", () => {
    const missing = dayBefore(7);
    const history = steadyDays().map((d) => (d.date === missing ? { ...d, sales: [] } : d));
    const plan = forecastProduct({ history, targetDate: TARGET, missingDates: [missing] });
    expect(plan.baseMedian).toBe(100);
    expect(plan.planned).toBe(100);
    expect(plan.reasons.join(" ")).toContain(`No POS sales were imported for ${missing}: left out`);
  });

  test("without the list, an empty day still counts as zero (the old behaviour, so callers must pass it)", () => {
    const missing = dayBefore(3);
    const history = steadyDays().filter((d) => d.date !== missing);
    expect(forecastProduct({ history, targetDate: TARGET }).trendFactor).toBeLessThan(1);
  });
});
