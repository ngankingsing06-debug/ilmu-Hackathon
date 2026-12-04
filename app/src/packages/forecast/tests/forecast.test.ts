import { describe, expect, test } from "vitest";
import { forecastProduct } from "../index.js";
import { day } from "./fixtures.js";

// The Bake Plan below is always for Tuesday 1 Dec 2026.
// Tuesdays before it, most recent first: Nov 24, Nov 17, Nov 10, Nov 3, Oct 27, Oct 20, Oct 13, Oct 6, Sep 29.
// Trend windows: "last 14 days" = Nov 17 .. Nov 30, "the 14 days before" = Nov 3 .. Nov 16.
const TARGET = "2026-12-01";

/** A day with no Sell-out worth mentioning: everything sold in one go at 10:00. */
const sold = (date: string, produced: number | null, units: number) => day(date, produced, [[600, units]]);

describe("forecastProduct: base demand (proposal §7 ②)", () => {
  test("no history -> planned 0 with a reason", () => {
    const forecast = forecastProduct({ history: [], targetDate: TARGET });
    expect(forecast.demand).toBe(0);
    expect(forecast.planned).toBe(0);
    expect(forecast.reasons).toEqual([expect.stringMatching(/no sales history/i)]);
  });

  test("other weekdays, the target date itself and later dates are not history for a Tuesday", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-25", 70, 50), // Wednesday
        sold("2026-12-01", 70, 50), // the target date
        sold("2026-12-08", 70, 50), // the Tuesday after
      ],
      targetDate: TARGET,
    });
    expect(forecast.planned).toBe(0);
    expect(forecast.reasons).toEqual(expect.arrayContaining([expect.stringMatching(/no sales history/i)]));
  });

  test("base demand is the median of what the same weekdays sold", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-24", 70, 50),
        sold("2026-11-17", 70, 46),
        sold("2026-11-10", 70, 44),
        sold("2026-11-03", 70, 52),
        sold("2026-10-27", 70, 60),
        sold("2026-11-25", 70, 500), // a Wednesday
        sold("2026-11-11", 70, 500), // the Wednesday two weeks before it, so the trend stays level
      ],
      targetDate: TARGET,
    });
    // Tuesdays in order: 44, 46, 50, 52, 60 -> the middle one is 50. The Wednesdays do not enter.
    expect(forecast.baseMedian).toBe(50);
    // Trend: last 14 days 50 + 46 + 500 = 596, the 14 before 44 + 52 + 500 = 596 -> factor 1. 50 x 1 = 50.
    expect(forecast.demand).toBe(50);
    expect(forecast.planned).toBe(50);
    expect(forecast.reasons[0]).toContain("last 5 Tuesdays");
  });

  test("only the 8 most recent same weekdays count", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-09-29", 120, 100), // the 9th Tuesday back: too old
        sold("2026-10-06", 70, 60),
        sold("2026-10-13", 70, 60),
        sold("2026-10-20", 70, 40),
        sold("2026-10-27", 70, 40),
        sold("2026-11-03", 70, 52),
        sold("2026-11-10", 70, 44),
        sold("2026-11-17", 70, 46),
        sold("2026-11-24", 70, 50),
      ],
      targetDate: TARGET,
    });
    // The 8 most recent in order: 40, 40, 44, 46, 50, 52, 60, 60 -> (46 + 50) / 2 = 48.
    // (With the 9th day, 100, the median would be 50.)
    expect(forecast.baseMedian).toBe(48);
    expect(forecast.reasons[0]).toContain("last 8 Tuesdays");
  });

  test("an early Sell-out day enters the median at its true demand, not at what it sold", () => {
    const forecast = forecastProduct({
      history: [
        // Kaya rolls: all 35 gone by 14:00 = 840.
        day("2026-11-24", 35, [[540, 20], [840, 15]]),
        // Ordinary Tuesdays: 30 of 50 by 14:00 (0.6) and 32 of 40 by 14:00 (0.8) -> F(14:00) = 0.7.
        day("2026-11-17", 60, [[600, 25], [840, 5], [1020, 20]]),
        day("2026-11-10", 60, [[600, 32], [1020, 8]]),
      ],
      targetDate: TARGET,
    });
    // Demands: 35 / 0.7 = 50, 50, 40 -> median 50. (Uncorrected: 35, 40, 50 -> 40.)
    expect(forecast.baseMedian).toBeCloseTo(50, 9);
  });
});

// Production is left unrecorded (null) in this block, so the plan simply follows demand.
describe("forecastProduct: trend factor (proposal §7 ②)", () => {
  test("is units sold in the last 14 days ÷ the 14 days before, over every weekday", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-27", null, 21), // Friday, 4 days before
        sold("2026-11-24", null, 50), // Tuesday
        sold("2026-11-17", null, 50), // Tuesday, 14 days before: still "last 14 days"
        sold("2026-11-16", null, 10), // Monday, 15 days before: first day of the earlier window
        sold("2026-11-10", null, 50), // Tuesday
        sold("2026-11-03", null, 50), // Tuesday, 28 days before: last day of the earlier window
        sold("2026-11-02", null, 1000), // Monday, 29 days before: in neither window
      ],
      targetDate: TARGET,
    });
    // Last 14 days: 21 + 50 + 50 = 121. The 14 before: 10 + 50 + 50 = 110. 121 / 110 = 1.1.
    expect(forecast.trendFactor).toBeCloseTo(1.1, 10);
    // Tuesdays all sold 50 -> median 50. 50 x 1.1 = 55, and 55 whole units are enough.
    expect(forecast.baseMedian).toBe(50);
    expect(forecast.demand).toBeCloseTo(55, 9);
    expect(forecast.planned).toBe(55);
    expect(forecast.reasons).toEqual(expect.arrayContaining([expect.stringContaining("trend factor 1.1")]));
  });

  test("is capped at 1.2 when sales doubled", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-24", null, 80),
        sold("2026-11-17", null, 80),
        sold("2026-11-10", null, 40),
        sold("2026-11-03", null, 40),
      ],
      targetDate: TARGET,
    });
    // (80 + 80) / (40 + 40) = 2 -> capped to 1.2.
    expect(forecast.trendFactor).toBe(1.2);
    // Median of 40, 40, 80, 80 = (40 + 80) / 2 = 60. 60 x 1.2 = 72.
    expect(forecast.demand).toBeCloseTo(72, 9);
    expect(forecast.planned).toBe(72);
    expect(forecast.reasons).toEqual(expect.arrayContaining([expect.stringContaining("trend factor 1.2")]));
  });

  test("is capped at 0.8 when sales halved", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-24", null, 40),
        sold("2026-11-17", null, 40),
        sold("2026-11-10", null, 80),
        sold("2026-11-03", null, 80),
      ],
      targetDate: TARGET,
    });
    // (40 + 40) / (80 + 80) = 0.5 -> capped to 0.8.
    expect(forecast.trendFactor).toBe(0.8);
    // Median 60 as above. 60 x 0.8 = 48.
    expect(forecast.demand).toBeCloseTo(48, 9);
    expect(forecast.planned).toBe(48);
    expect(forecast.reasons).toEqual(expect.arrayContaining([expect.stringContaining("trend factor 0.8")]));
  });

  test("is 1 when nothing was sold in the earlier 14 days", () => {
    const forecast = forecastProduct({
      history: [sold("2026-11-24", null, 50), sold("2026-11-17", null, 46)],
      targetDate: TARGET,
    });
    expect(forecast.trendFactor).toBe(1);
    // Median of 46 and 50 = 48, unchanged by the trend.
    expect(forecast.demand).toBe(48);
    expect(forecast.planned).toBe(48);
  });
});

// Day shapes for the block below. Usual production is 48 on every one of them.
/** Ordinary Tuesday: 40 sold of 48, 24 of them by 14:00 -> share by 14:00 = 24 / 40 = 0.6. */
const ordinary40 = (date: string) => day(date, 48, [[600, 24], [1020, 16]]);
/** Ordinary Tuesday: 45 sold of 48, 27 of them by 14:00 -> share by 14:00 = 27 / 45 = 0.6. */
const ordinary45 = (date: string) => day(date, 48, [[600, 27], [1020, 18]]);
/** Early Sell-out: all 48 gone by 14:00 = 840. With F(14:00) = 0.6 its true demand is 48 / 0.6 = 80. */
const goneBy2pm = (date: string) => day(date, 48, [[600, 30], [840, 18]]);
/** Late Sell-out: the last of 48 goes at 19:30 = 1170, inside the last hour before the 20:00 closing. */
const goneAtHalfPast7 = (date: string) => day(date, 48, [[600, 30], [1170, 18]]);

describe("forecastProduct: never decide from one day (proposal §7 ③)", () => {
  test("one early Sell-out in the last 4 same weekdays does not raise the plan above usual production", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-27", null, 30), // Friday: lifts the last 14 days
        ordinary45("2026-11-24"),
        ordinary45("2026-11-17"),
        sold("2026-11-13", null, 7), // Friday
        goneBy2pm("2026-11-10"),
        ordinary45("2026-11-03"),
      ],
      targetDate: TARGET,
    });
    // Demands: 45, 45, 48 / 0.6 = 80, 45 -> in order 45, 45, 45, 80 -> median 45.
    expect(forecast.baseMedian).toBe(45);
    // Trend: (30 + 45 + 45) / (7 + 48 + 45) = 120 / 100 = 1.2. Demand 45 x 1.2 = 54, above the usual 48.
    expect(forecast.trendFactor).toBeCloseTo(1.2, 10);
    expect(forecast.demand).toBeCloseTo(54, 9);
    expect(forecast.earlySellOuts).toEqual({ count: 1, of: 4 });
    expect(forecast.planned).toBe(48);
    expect(forecast.raisedBy).toBe(0);
    expect(forecast.reasons).toEqual(
      expect.arrayContaining([expect.stringMatching(/1 of the last 4 Tuesdays.*not raised/)]),
    );
  });

  test("two early Sell-outs in the last 4 same weekdays are still not enough", () => {
    const forecast = forecastProduct({
      history: [goneBy2pm("2026-11-24"), goneBy2pm("2026-11-17"), ordinary40("2026-11-10"), ordinary40("2026-11-03")],
      targetDate: TARGET,
    });
    // Demands 80, 80, 40, 40 -> median 60. Trend (48 + 48) / (40 + 40) = 1.2. Demand 72, above the usual 48.
    expect(forecast.demand).toBeCloseTo(72, 9);
    expect(forecast.earlySellOuts).toEqual({ count: 2, of: 4 });
    expect(forecast.planned).toBe(48);
    expect(forecast.raisedBy).toBe(0);
  });

  test("early Sell-out on 3 of the last 4 same weekdays raises the plan, capped at +20%, and says why", () => {
    const forecast = forecastProduct({
      history: [
        goneBy2pm("2026-11-24"),
        goneBy2pm("2026-11-17"),
        sold("2026-11-13", null, 8), // Friday: keeps the trend level
        goneBy2pm("2026-11-10"),
        ordinary40("2026-11-03"),
      ],
      targetDate: TARGET,
    });
    // Demands 80, 80, 80, 40 -> median 80. Trend (48 + 48) / (8 + 48 + 40) = 96 / 96 = 1. Demand 80.
    expect(forecast.baseMedian).toBeCloseTo(80, 9);
    expect(forecast.trendFactor).toBe(1);
    expect(forecast.demand).toBeCloseTo(80, 9);
    expect(forecast.earlySellOuts).toEqual({ count: 3, of: 4 });
    // Usual 48. One step is at most +20%: 48 x 1.2 = 57.6, which is less than 80 -> bake 58.
    expect(forecast.planned).toBe(58);
    expect(forecast.raisedBy).toBeCloseTo(0.2, 10);
    expect(forecast.reasons).toContain("Sold out early on 3 of the last 4 Tuesdays: plan raised 20% (48 → 58).");
  });

  test("a retail shop's reasons say the usual stock on the shelf, not a bake plan (review r4 nit)", () => {
    const history = [goneBy2pm("2026-11-24"), goneBy2pm("2026-11-17"), sold("2026-11-13", null, 8), goneBy2pm("2026-11-10"), ordinary40("2026-11-03")];
    const forecast = forecastProduct({ history, targetDate: TARGET, retail: true });
    expect(forecast.planned).toBe(58);
    expect(forecast.reasons).toContain("Ran out early on 3 of the last 4 Tuesdays: the usual 48 on the shelf goes up 20% to 58.");
    expect(forecast.reasons.join(" ")).not.toMatch(/plan raised|bake/i);
    const fewer = forecastProduct({ history: [goneBy2pm("2026-11-24"), goneBy2pm("2026-11-17"), ordinary40("2026-11-10"), ordinary40("2026-11-03")], targetDate: TARGET, retail: true });
    expect(fewer.reasons).toContain("Demand 72 is above the usual 48 on the shelf, but it ran out early on only 2 of the last 4 Tuesdays: kept at 48.");
  });

  test("the raise stops at demand when demand is less than 20% above usual production", () => {
    // Sell-out at 17:00 = 1020 (early: before 19:00). The ordinary day had sold 24 of 25 by 17:00 -> F = 0.96.
    const goneBy5pm = (date: string) => day(date, 48, [[600, 30], [1020, 18]]);
    const forecast = forecastProduct({
      history: [
        goneBy5pm("2026-11-24"),
        goneBy5pm("2026-11-17"),
        sold("2026-11-13", null, 23), // Friday: keeps the trend level
        goneBy5pm("2026-11-10"),
        day("2026-11-03", 48, [[600, 24], [1110, 1]]),
      ],
      targetDate: TARGET,
    });
    // Demands 48 / 0.96 = 50 three times, and 25 -> median 50. Trend 96 / (23 + 48 + 25) = 1. Demand 50.
    expect(forecast.demand).toBeCloseTo(50, 9);
    // 50 is under the cap of 57.6, so the plan is 50: 2 above 48 = 2 / 48 = 0.0417 (4%).
    expect(forecast.planned).toBe(50);
    expect(forecast.raisedBy).toBeCloseTo(0.0417, 4);
    expect(forecast.reasons).toContain("Sold out early on 3 of the last 4 Tuesdays: plan raised 4% (48 → 50).");
  });

  test("maxStep sets how far one raise may go", () => {
    const forecast = forecastProduct({
      history: [
        goneBy2pm("2026-11-24"),
        goneBy2pm("2026-11-17"),
        sold("2026-11-13", null, 8),
        goneBy2pm("2026-11-10"),
        ordinary40("2026-11-03"),
      ],
      targetDate: TARGET,
      options: { maxStep: 0.1 },
    });
    // Same history as the +20% example (demand 80). 48 x 1.1 = 52.8 -> bake 53.
    expect(forecast.planned).toBe(53);
    expect(forecast.raisedBy).toBeCloseTo(0.1, 10);
    expect(forecast.reasons).toContain("Sold out early on 3 of the last 4 Tuesdays: plan raised 10% (48 → 53).");
  });

  test("Sell-outs in the last hour before closing are not evidence for baking more", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-27", null, 24), // Friday
        goneAtHalfPast7("2026-11-24"),
        goneAtHalfPast7("2026-11-17"),
        sold("2026-11-13", null, 12), // Friday
        goneAtHalfPast7("2026-11-10"),
        ordinary40("2026-11-03"),
      ],
      targetDate: TARGET,
    });
    // Late Sell-outs are not corrected: demands 48, 48, 48, 40 -> median 48.
    // Trend (24 + 48 + 48) / (12 + 48 + 40) = 120 / 100 = 1.2. Demand 57.6, above the usual 48.
    expect(forecast.demand).toBeCloseTo(57.6, 9);
    expect(forecast.earlySellOuts).toEqual({ count: 0, of: 4 });
    expect(forecast.planned).toBe(48);
    expect(forecast.raisedBy).toBe(0);
  });

  test("only the last 4 same weekdays are evidence, older early Sell-outs are not", () => {
    const forecast = forecastProduct({
      history: [
        goneBy2pm("2026-11-24"),
        ordinary40("2026-11-17"),
        ordinary40("2026-11-10"),
        ordinary40("2026-11-03"),
        goneBy2pm("2026-10-27"),
        goneBy2pm("2026-10-20"),
        goneBy2pm("2026-10-13"),
      ],
      targetDate: TARGET,
    });
    // Demands: 80 four times, 40 three times -> the 4th of 7 in order (40, 40, 40, 80, ...) is 80.
    // Trend (48 + 40) / (40 + 40) = 1.1. Demand 88, far above the usual 48.
    expect(forecast.demand).toBeCloseTo(88, 9);
    // 4 early Sell-outs in 7 weeks, but only 1 in the last 4.
    expect(forecast.earlySellOuts).toEqual({ count: 1, of: 4 });
    expect(forecast.planned).toBe(48);
  });

  test("with only 3 same weekdays of history, 3 early Sell-outs out of 3 raise the plan", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-27", null, 24), // Friday
        goneBy2pm("2026-11-24"),
        goneBy2pm("2026-11-17"),
        sold("2026-11-13", null, 52), // Friday
        goneBy2pm("2026-11-10"),
      ],
      targetDate: TARGET,
    });
    // No ordinary day to learn F from, so each day counts as the 48 it sold -> median 48.
    // Trend (24 + 48 + 48) / (52 + 48) = 1.2. Demand 57.6 = exactly the cap 48 x 1.2 -> bake 58.
    expect(forecast.earlySellOuts).toEqual({ count: 3, of: 3 });
    expect(forecast.planned).toBe(58);
    expect(forecast.raisedBy).toBeCloseTo(0.2, 10);
    expect(forecast.reasons).toContain("Sold out early on 3 of the last 3 Tuesdays: plan raised 20% (48 → 58).");
  });

  test("usual production is the median produced of the last 4 same weekdays that recorded it", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-24", 40, 30),
        sold("2026-11-17", 44, 30),
        sold("2026-11-10", null, 90), // production not recorded
        sold("2026-11-03", 60, 50),
        sold("2026-10-27", 100, 90), // older than the last 4: not part of "usual"
        sold("2026-10-20", 100, 90),
      ],
      targetDate: TARGET,
    });
    // Demands in order 30, 30, 50, 90, 90, 90 -> (50 + 90) / 2 = 70. Trend (30 + 30) / (90 + 50) = 0.43 -> 0.8.
    // Demand 70 x 0.8 = 56. Usual = median of 40, 44, 60 = 44. 56 > 44 with no early Sell-out -> stay at 44.
    // (Counting the older 100s, usual would be 60 and the plan 56.)
    expect(forecast.demand).toBeCloseTo(56, 9);
    expect(forecast.earlySellOuts).toEqual({ count: 0, of: 4 });
    expect(forecast.planned).toBe(44);
  });

  test("baking less than usual is always allowed", () => {
    const forecast = forecastProduct({
      history: [
        sold("2026-11-24", 70, 50),
        sold("2026-11-17", 70, 46),
        sold("2026-11-10", 70, 44),
        sold("2026-11-03", 70, 52),
      ],
      targetDate: TARGET,
    });
    // In order 44, 46, 50, 52 -> (46 + 50) / 2 = 48. Trend (50 + 46) / (44 + 52) = 1. Demand 48 < usual 70.
    expect(forecast.planned).toBe(48);
    expect(forecast.raisedBy).toBe(0);
    expect(forecast.reasons).toEqual(expect.arrayContaining([expect.stringMatching(/below the usual 70/)]));
  });
});

describe("forecastProduct: festive factor (proposal §7 ②)", () => {
  // Median (46 + 50) / 2 = 48, trend (50 + 46) / (44 + 52) = 1 -> demand 48, under the usual 70.
  const quietTuesdays = [
    sold("2026-11-24", 70, 50),
    sold("2026-11-17", 70, 46),
    sold("2026-11-10", 70, 44),
    sold("2026-11-03", 70, 52),
  ];

  test("festiveFactor multiplies the plan and is mentioned in the reasons", () => {
    const forecast = forecastProduct({ history: quietTuesdays, targetDate: TARGET, festiveFactor: 1.5 });
    // 48 x 1.5 = 72. `demand` stays the everyday figure, before the festive factor.
    expect(forecast.planned).toBe(72);
    expect(forecast.festiveFactor).toBe(1.5);
    expect(forecast.demand).toBe(48);
    expect(forecast.reasons).toContain("Festive factor 1.5: plan goes from 48 to 72.");
  });

  test("without a festive factor the plan is untouched and no festive reason is given", () => {
    const forecast = forecastProduct({ history: quietTuesdays, targetDate: TARGET });
    expect(forecast.festiveFactor).toBe(1);
    expect(forecast.planned).toBe(48);
    expect(forecast.reasons.filter((reason) => /festive/i.test(reason))).toEqual([]);
  });

  test("the festive factor is applied after the +20% cap, not before it", () => {
    const forecast = forecastProduct({
      history: [
        goneBy2pm("2026-11-24"),
        goneBy2pm("2026-11-17"),
        sold("2026-11-13", null, 8),
        goneBy2pm("2026-11-10"),
        ordinary40("2026-11-03"),
      ],
      targetDate: TARGET,
      festiveFactor: 1.5,
    });
    // The +20% example: capped at 48 x 1.2 = 57.6. Then 57.6 x 1.5 = 86.4 -> bake 87.
    // (Festive first would be 80 x 1.5 = 120, capped back to 57.6 -> 58.)
    expect(forecast.planned).toBe(87);
    expect(forecast.raisedBy).toBeCloseTo(0.2, 10);
    expect(forecast.demand).toBeCloseTo(80, 9);
    expect(forecast.reasons).toContain("Sold out early on 3 of the last 4 Tuesdays: plan raised 20% (48 → 58).");
    expect(forecast.reasons).toContain("Festive factor 1.5: plan goes from 58 to 87.");
  });
});

// Review 2026-11-29 (B8): the proposal's headline case, a product that sells out by noon every week.
describe("forecastProduct: a product that sells out early on every same weekday", () => {
  const TUESDAYS = ["2026-11-24", "2026-11-17", "2026-11-10", "2026-11-03", "2026-10-27", "2026-10-20", "2026-10-13", "2026-10-06"];
  /** 40 baked, all 40 gone at 12:00 (720). */
  const goneByNoon = (date: string) => day(date, 40, [[720, 40]]);

  test("is raised one step even when no ordinary day shows how much more it would sell", () => {
    const forecast = forecastProduct({ history: TUESDAYS.map(goneByNoon), targetDate: TARGET });
    // What sold (40) is only a floor for demand; 4 of 4 early Sell-outs -> one step up: 40 x 1.2 = 48.
    expect(forecast.earlySellOuts).toEqual({ count: 4, of: 4 });
    expect(forecast.planned).toBe(48);
    expect(forecast.reasons).toContain("Sold out early on 4 of the last 4 Tuesdays: plan raised 20% (40 → 48).");
  });

  test("learns the usual shape of a day from other weekdays when every Tuesday sold out", () => {
    // Wednesdays never sell out: 20 of 40 sold by 12:00 -> F(12:00) = 0.5, so each Tuesday's demand is 40 / 0.5 = 80.
    const wednesdays = TUESDAYS.map((t) => day(`2026-${t.slice(5, 7)}-${String(Number(t.slice(8)) + 1).padStart(2, "0")}`, 60, [[720, 20], [1020, 20]]));
    const forecast = forecastProduct({ history: [...TUESDAYS.map(goneByNoon), ...wednesdays], targetDate: TARGET });
    expect(forecast.baseMedian).toBeCloseTo(80, 9);
    expect(forecast.planned).toBe(48);
  });
});
