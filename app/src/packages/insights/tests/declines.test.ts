import { describe, expect, test } from "vitest";
import { findDeclines, type SellOut } from "../index.js";

/**
 * Looking back from Sunday 29 Nov 2026:
 *   recent   = the 28 days  1 Nov … 28 Nov
 *   previous = the 28 days  4 Oct … 31 Oct
 */
const AS_OF = "2026-11-29";

const sold = (date: string, product: string, units: number) => ({ date, product, sold: units });
const soldOutOn = (product: string, ...dates: string[]): SellOut[] => dates.map((date) => ({ date, product, minute: 840 }));

describe("long-term decline (proposal 7 ⑤)", () => {
  test("a product down 25% is reported with its drop", () => {
    const dailySold = [
      sold("2026-10-04", "kaya roll", 100), // first day of the previous window
      sold("2026-10-17", "kaya roll", 200),
      sold("2026-10-31", "kaya roll", 100), // last day of the previous window: previous = 400
      sold("2026-11-01", "kaya roll", 150), // first day of the recent window
      sold("2026-11-28", "kaya roll", 150), // last day of the recent window: recent = 300
    ];

    const declines = findDeclines({ dailySold, sellOuts: [], asOf: AS_OF });

    // drop = 1 − 300 ÷ 400 = 0.25
    expect(declines).toHaveLength(1);
    expect(declines[0]).toMatchObject({ product: "kaya roll", recent: 300, previous: 400 });
    expect(declines[0]?.drop).toBeCloseTo(0.25, 10);
  });

  test("a product down 10% is not reported", () => {
    // drop = 1 − 180 ÷ 200 = 0.10, not above 0.15
    const dailySold = [sold("2026-10-10", "red bean bun", 200), sold("2026-11-10", "red bean bun", 180)];

    expect(findDeclines({ dailySold, sellOuts: [], asOf: AS_OF })).toEqual([]);
  });

  test("a product down exactly 15% is not reported: the drop must be more than minDrop", () => {
    // drop = 1 − 85 ÷ 100 = 0.15
    const dailySold = [sold("2026-10-10", "red bean bun", 100), sold("2026-11-10", "red bean bun", 85)];

    expect(findDeclines({ dailySold, sellOuts: [], asOf: AS_OF })).toEqual([]);
  });

  test("minDrop changes how large a drop is reported", () => {
    // drop = 1 − 180 ÷ 200 = 0.10, above 0.05
    const dailySold = [sold("2026-10-10", "red bean bun", 200), sold("2026-11-10", "red bean bun", 180)];

    const declines = findDeclines({ dailySold, sellOuts: [], asOf: AS_OF, minDrop: 0.05 });

    expect(declines).toHaveLength(1);
    expect(declines[0]).toMatchObject({ product: "red bean bun", recent: 180, previous: 200 });
    expect(declines[0]?.drop).toBeCloseTo(0.1, 10);
  });

  test("sales on asOf itself, after it, or more than 56 days back are not counted", () => {
    const dailySold = [
      sold("2026-10-03", "kaya roll", 1000), // the day before the previous window
      sold("2026-10-04", "kaya roll", 400), // previous = 400
      sold("2026-11-28", "kaya roll", 300), // recent = 300
      sold("2026-11-29", "kaya roll", 1000), // asOf itself: the day is not over
      sold("2026-11-30", "kaya roll", 1000),
    ];

    const declines = findDeclines({ dailySold, sellOuts: [], asOf: AS_OF });

    // drop = 1 − 300 ÷ 400 = 0.25
    expect(declines).toHaveLength(1);
    expect(declines[0]).toMatchObject({ product: "kaya roll", recent: 300, previous: 400 });
    expect(declines[0]?.drop).toBeCloseTo(0.25, 10);
  });

  test("a drop that coincides with more Sell-out days in the recent window is not reported", () => {
    // 400 → 300 is 25% down, but it sold out on 3 recent days against 1 before: supply-limited
    const dailySold = [sold("2026-10-10", "kaya roll", 400), sold("2026-11-10", "kaya roll", 300)];
    const sellOuts = [
      ...soldOutOn("kaya roll", "2026-10-10"),
      ...soldOutOn("kaya roll", "2026-11-05", "2026-11-12", "2026-11-19"),
    ];

    expect(findDeclines({ dailySold, sellOuts, asOf: AS_OF })).toEqual([]);
  });

  test("Sell-outs do not explain a drop when there were no more of them than before", () => {
    // 2 Sell-out days in each window: the product was just as available, and still sold 25% less
    const dailySold = [sold("2026-10-10", "kaya roll", 400), sold("2026-11-10", "kaya roll", 300)];
    const sellOuts = [
      ...soldOutOn("kaya roll", "2026-10-10", "2026-10-17"),
      ...soldOutOn("kaya roll", "2026-11-05", "2026-11-12"),
    ];

    const declines = findDeclines({ dailySold, sellOuts, asOf: AS_OF });

    expect(declines.map((decline) => decline.product)).toEqual(["kaya roll"]);
  });

  test("only the product's own Sell-out days inside the two windows are compared, each day once", () => {
    const dailySold = [sold("2026-10-10", "kaya roll", 400), sold("2026-11-10", "kaya roll", 300)];
    const sellOuts = [
      ...soldOutOn("kaya roll", "2026-10-10"), // previous: 1 day
      ...soldOutOn("kaya roll", "2026-11-05", "2026-11-05"), // recent: the same day listed twice is 1 day
      ...soldOutOn("kaya roll", "2026-11-29", "2026-11-30"), // asOf and later: outside the recent window
      ...soldOutOn("pandan bun", "2026-11-05", "2026-11-12", "2026-11-19"), // another product
    ];

    const declines = findDeclines({ dailySold, sellOuts, asOf: AS_OF });

    // 1 recent Sell-out day against 1 before: not explained, so the 25% drop is reported
    expect(declines.map((decline) => decline.product)).toEqual(["kaya roll"]);
  });

  test("the largest drop comes first", () => {
    const dailySold = [
      sold("2026-10-10", "kaya roll", 400),
      sold("2026-11-10", "kaya roll", 300), // 1 − 300 ÷ 400 = 0.25
      sold("2026-10-10", "curry puff", 100), // nothing sold since: 1 − 0 ÷ 100 = 1
      sold("2026-10-10", "red bean bun", 200),
      sold("2026-11-10", "red bean bun", 100), // 1 − 100 ÷ 200 = 0.5
    ];

    const declines = findDeclines({ dailySold, sellOuts: [], asOf: AS_OF });

    expect(declines).toEqual([
      { product: "curry puff", recent: 0, previous: 100, drop: 1 },
      { product: "red bean bun", recent: 100, previous: 200, drop: 0.5 },
      { product: "kaya roll", recent: 300, previous: 400, drop: 0.25 },
    ]);
  });

  test("a product with no sales in the previous window, or one that grew, is not reported", () => {
    const dailySold = [
      sold("2026-11-10", "pandan bun", 50), // new this month: nothing to compare with
      sold("2026-10-10", "donut", 100),
      sold("2026-11-10", "donut", 150), // grew
    ];

    expect(findDeclines({ dailySold, sellOuts: [], asOf: AS_OF })).toEqual([]);
  });
});
