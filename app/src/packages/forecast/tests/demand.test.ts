import { describe, expect, test } from "vitest";
import { estimateDemand, lostSales, shareSoldBy, soldOutAt } from "../index.js";
import { day } from "./fixtures.js";

// Minutes after local midnight used below: 9:00 = 540, 10:00 = 600, 14:00 = 840, 15:00 = 900,
// 17:00 = 1020, 19:00 = 1140, 19:30 = 1170, 20:00 (default closing) = 1200.

describe("soldOutAt: when a product reached Sell-out", () => {
  test("is the minute of the sale that used up the day's production", () => {
    // 20 sold at 9:00, then 15 at 14:00: the 35th unit goes at 14:00 = 840.
    expect(soldOutAt(day("2026-11-24", 35, [[540, 20], [840, 15]]))).toBe(840);
  });

  test("is null when fewer units were sold than produced", () => {
    // 20 + 14 = 34 sold of 35 produced.
    expect(soldOutAt(day("2026-11-24", 35, [[540, 20], [840, 14]]))).toBeNull();
  });

  test("is null when production was not recorded", () => {
    expect(soldOutAt(day("2026-11-24", null, [[540, 20], [840, 15]]))).toBeNull();
  });

  test("reads sales in time order, whatever order they are listed in", () => {
    // In time order: 20 by 10:00, 35 by 15:00, so the 30th unit goes at 15:00 = 900.
    // (Read in listed order it would look like 10:00.)
    expect(soldOutAt(day("2026-11-24", 30, [[900, 15], [600, 20]]))).toBe(900);
  });

  test("when more was sold than recorded as produced, it is the sale that reached the produced count", () => {
    // 15 by 10:00, 25 by 14:00 (passes 20), 30 by 17:00.
    expect(soldOutAt(day("2026-11-24", 20, [[600, 15], [840, 10], [1020, 5]]))).toBe(840);
  });
});

// Two ordinary days (no Sell-out) used as the "normal shape of a day".
// slowStart: 30 of 50 units by 14:00 (the 14:00 sale itself counts) -> 30 / 50 = 0.6
// fastStart: 32 of 40 units by 14:00                                -> 32 / 40 = 0.8
const slowStart = day("2026-11-17", 60, [[600, 25], [840, 5], [1020, 20]]);
const fastStart = day("2026-11-10", null, [[600, 32], [1020, 8]]);

describe("shareSoldBy: F(T), the share of a day's sales normally made by a time", () => {
  test("is the mean of each ordinary day's share, sales at that minute included", () => {
    // (0.6 + 0.8) / 2 = 0.7. (Pooling the units instead would give 62 / 90 = 0.689.)
    expect(shareSoldBy([slowStart, fastStart], 840)).toBeCloseTo(0.7, 10);
  });

  test("leaves out Sell-out days and days with no sales", () => {
    // The Sell-out day had sold 20 / 20 = 1.0 by 14:00; counting it would give (0.6 + 0.8 + 1) / 3 = 0.8.
    const sellOut = day("2026-11-03", 20, [[600, 20]]);
    const closed = day("2026-10-27", 40, []);
    expect(shareSoldBy([slowStart, sellOut, closed, fastStart], 840)).toBeCloseTo(0.7, 10);
  });

  test("is 0 when ordinary days had sold nothing yet by that time", () => {
    expect(shareSoldBy([slowStart, fastStart], 540)).toBe(0);
  });

  test("is null when there is no ordinary day with sales to learn from", () => {
    expect(shareSoldBy([], 840)).toBeNull();
    expect(shareSoldBy([day("2026-11-03", 20, [[600, 20]]), day("2026-10-27", 40, [])], 840)).toBeNull();
  });
});

describe("estimateDemand: true demand of one day (proposal §7 ①)", () => {
  test("kaya roll worked example: 35 sold, Sell-out at 2 pm, 70% normally sold by 2 pm -> demand 50", () => {
    // The 35th of 35 produced goes at 14:00 = 840. F(14:00) = (0.6 + 0.8) / 2 = 0.7. 35 / 0.7 = 50.
    const kayaRolls = day("2026-11-24", 35, [[540, 20], [840, 15]]);
    expect(estimateDemand(kayaRolls, [slowStart, fastStart])).toBeCloseTo(50, 9);
  });

  test("a day without a Sell-out is worth exactly what it sold", () => {
    // 25 + 5 + 20 = 50 sold of 60 produced.
    expect(estimateDemand(slowStart, [fastStart])).toBe(50);
  });

  // An ordinary day that still sells in the last hour (sales at 10:00, 19:15 = 1155, 19:45 = 1185):
  // 28 of 40 by 19:00 -> 28 / 40 = 0.7, and 28 + 7 = 35 of 40 by 19:30 -> 35 / 40 = 0.875.
  const lateTrade = day("2026-11-17", 60, [[600, 28], [1155, 7], [1185, 5]]);

  test("a day that sold out only in the last hour before closing is not corrected", () => {
    // Sell-out at 19:30 = 1170; closing 20:00 = 1200, so early means 19:00 = 1140 or before.
    // (Corrected it would be 35 / 0.875 = 40.)
    const lateSellOut = day("2026-11-24", 35, [[540, 20], [1170, 15]]);
    expect(estimateDemand(lateSellOut, [lateTrade])).toBe(35);
  });

  test("a Sell-out exactly one hour before closing counts as early and is corrected", () => {
    // Sell-out at 19:00 = 1140 = 1200 - 60. F(19:00) = 0.7. 35 / 0.7 = 50.
    const sellOutAtSeven = day("2026-11-24", 35, [[540, 20], [1140, 15]]);
    expect(estimateDemand(sellOutAtSeven, [lateTrade])).toBeCloseTo(50, 9);
  });

  test("a later closing time makes a 7:30 pm Sell-out early", () => {
    // Closing 22:00 = 1320, early = 21:00 or before. F(19:30) = 0.875. 35 / 0.875 = 40.
    const lateSellOut = day("2026-11-24", 35, [[540, 20], [1170, 15]]);
    expect(estimateDemand(lateSellOut, [lateTrade], { closeMinute: 1320 })).toBeCloseTo(40, 9);
  });

  test("a wider early margin leaves a 7 pm Sell-out uncorrected", () => {
    // Margin 120 min: early = 18:00 = 1080 or before, and 19:00 is after that.
    const sellOutAtSeven = day("2026-11-24", 35, [[540, 20], [1140, 15]]);
    expect(estimateDemand(sellOutAtSeven, [lateTrade], { earlyMarginMinutes: 120 })).toBe(35);
  });

  test("an early Sell-out with no ordinary day to compare against keeps the units sold", () => {
    const kayaRolls = day("2026-11-24", 35, [[540, 20], [840, 15]]);
    expect(estimateDemand(kayaRolls, [])).toBe(35);
  });

  test("an early Sell-out at a time when ordinary days have sold nothing keeps the units sold", () => {
    // Sold out at 9:00 = 540; slowStart and fastStart make their first sale at 10:00, so F = 0.
    const goneAtOpening = day("2026-11-24", 20, [[540, 20]]);
    expect(estimateDemand(goneAtOpening, [slowStart, fastStart])).toBe(20);
  });
});

// Review 2026-11-29 (B18). Proposal §7 worked example: 35 sold by 14:00, ordinary days sell 70% by then.
describe("lostSales: units a Sell-out day could have sold", () => {
  test("is true demand minus what sold: 35 / 0.7 = 50, so 15 more could have sold", () => {
    const kaya = day("2026-11-24", 35, [[540, 20], [840, 15]]);
    expect(lostSales(kaya, [slowStart, fastStart])).toEqual({ soldOutAt: 840, sold: 35, demand: 50, units: 15 });
  });

  test("is null on a day that did not sell out early, or when nothing shows the usual shape of a day", () => {
    expect(lostSales(day("2026-11-24", 35, [[540, 20], [840, 14]]), [slowStart, fastStart])).toBeNull();
    expect(lostSales(day("2026-11-24", 35, [[540, 20], [840, 15]]), [])).toBeNull();
  });
});
