import { describe, expect, test } from "vitest";
import { findSubstitutions, type Receipt, type SellOut } from "../index.js";

/** The shop closes at 18:00. */
const CLOSE = 1080;
/** Kaya rolls sell out at 14:00 in these stories. */
const TWO_PM = 840;
/** A sale in the middle of the afternoon: after the Sell-out, before closing. */
const THREE_PM = 900;

const categories = {
  "kaya roll": "sweet bun",
  "red bean bun": "sweet bun",
  "pandan bun": "sweet bun",
  "coconut bun": "sweet bun",
  baguette: "bread",
};

// Tuesdays of autumn 2026 (1 Nov 2026 is a Sunday).
const TUE_27_OCT = "2026-10-27";
const TUE_3_NOV = "2026-11-03";
const WED_4_NOV = "2026-11-04";
const TUE_10_NOV = "2026-11-10";
const TUE_17_NOV = "2026-11-17";
const TUE_24_NOV = "2026-11-24";

let nextId = 1;
/** One Sales Receipt with a single line. */
function sale(date: string, minute: number, product: string, quantity: number): Receipt {
  return { id: `r${nextId++}`, date, minute, lines: [{ product, quantity }] };
}

/** Kaya rolls sold out at 14:00 on each of these days. */
function kayaSoldOutOn(...dates: string[]): SellOut[] {
  return dates.map((date) => ({ date, product: "kaya roll", minute: TWO_PM }));
}

describe("Substitution (proposal 7 ④)", () => {
  test("is reported when the faster sales repeat on 3 Sell-out days", () => {
    const receipts = [
      sale(TUE_3_NOV, THREE_PM, "red bean bun", 5), // usual afternoon: 5
      sale(TUE_10_NOV, THREE_PM, "red bean bun", 8), // 8 ÷ 5 = 1.6
      sale(TUE_17_NOV, THREE_PM, "red bean bun", 10), // 10 ÷ 5 = 2.0
      sale(TUE_24_NOV, THREE_PM, "red bean bun", 9), // 9 ÷ 5 = 1.8
    ];

    const found = findSubstitutions({
      receipts,
      sellOuts: kayaSoldOutOn(TUE_10_NOV, TUE_17_NOV, TUE_24_NOV),
      categories,
      closeMinute: CLOSE,
    });

    // averageRatio = (1.6 + 2.0 + 1.8) ÷ 3 = 5.4 ÷ 3 = 1.8
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ from: "kaya roll", to: "red bean bun", days: 3, sellOutDays: 3 });
    expect(found[0]?.averageRatio).toBeCloseTo(1.8, 10);
  });

  test("is not reported when it happened on a single Sell-out day", () => {
    const input = {
      receipts: [
        sale(TUE_3_NOV, THREE_PM, "red bean bun", 5), // usual afternoon: 5
        sale(TUE_10_NOV, THREE_PM, "red bean bun", 10), // 10 ÷ 5 = 2.0
      ],
      sellOuts: kayaSoldOutOn(TUE_10_NOV),
      categories,
      closeMinute: CLOSE,
    };

    expect(findSubstitutions(input)).toEqual([]);
    // The day itself did look like a Substitution: asking for only 1 day shows it.
    expect(findSubstitutions({ ...input, minDays: 1 })).toEqual([
      { from: "kaya roll", to: "red bean bun", days: 1, sellOutDays: 1, averageRatio: 2 },
    ]);
  });

  test("a product of a different category is never reported", () => {
    const input = {
      receipts: [
        sale(TUE_3_NOV, THREE_PM, "baguette", 5), // usual afternoon: 5
        sale(TUE_10_NOV, THREE_PM, "baguette", 15), // 15 ÷ 5 = 3.0
        sale(TUE_17_NOV, THREE_PM, "baguette", 15), // 3.0
        sale(TUE_24_NOV, THREE_PM, "baguette", 15), // 3.0
      ],
      sellOuts: kayaSoldOutOn(TUE_10_NOV, TUE_17_NOV, TUE_24_NOV),
      categories,
      closeMinute: CLOSE,
    };

    // baguette is "bread", kaya roll is "sweet bun"
    expect(findSubstitutions(input)).toEqual([]);
    // The same sales are a Substitution once the two share a category.
    expect(findSubstitutions({ ...input, categories: { ...categories, baguette: "sweet bun" } })).toEqual([
      { from: "kaya roll", to: "baguette", days: 3, sellOutDays: 3, averageRatio: 3 },
    ]);
  });

  test("products without a category are never paired", () => {
    const found = findSubstitutions({
      receipts: [
        sale(TUE_3_NOV, THREE_PM, "red bean bun", 5),
        sale(TUE_10_NOV, THREE_PM, "red bean bun", 10), // 10 ÷ 5 = 2.0, would count
      ],
      sellOuts: kayaSoldOutOn(TUE_10_NOV),
      categories: {},
      closeMinute: CLOSE,
      minDays: 1,
    });

    expect(found).toEqual([]);
  });

  test("counts only sales after the Sell-out minute, up to and including closing", () => {
    const receipts = [
      sale(TUE_3_NOV, 600, "red bean bun", 100), // morning of the usual day: outside the window
      sale(TUE_3_NOV, THREE_PM, "red bean bun", 5), // usual in (14:00, 18:00]: 5
      sale(TUE_10_NOV, 800, "red bean bun", 50), // before the Sell-out: ignored
      sale(TUE_10_NOV, TWO_PM, "red bean bun", 50), // the Sell-out minute itself: ignored
      sale(TUE_10_NOV, THREE_PM, "red bean bun", 4), // counted
      sale(TUE_10_NOV, CLOSE, "red bean bun", 4), // the closing minute: counted
      sale(TUE_10_NOV, CLOSE + 1, "red bean bun", 50), // after closing: ignored
    ];

    const found = findSubstitutions({ receipts, sellOuts: kayaSoldOutOn(TUE_10_NOV), categories, closeMinute: CLOSE, minDays: 1 });

    // after = 4 + 4 = 8; ratio = 8 ÷ 5 = 1.6
    expect(found).toHaveLength(1);
    expect(found[0]?.averageRatio).toBeCloseTo(1.6, 10);
  });

  test("usual is the mean over days of the same weekday on which the product did not sell out", () => {
    const receipts = [
      sale(TUE_27_OCT, THREE_PM, "red bean bun", 4),
      sale(TUE_3_NOV, THREE_PM, "red bean bun", 6), // usual Tuesday afternoon = (4 + 6) ÷ 2 = 5
      sale(WED_4_NOV, THREE_PM, "red bean bun", 100), // a Wednesday says nothing about Tuesdays
      sale(TUE_10_NOV, THREE_PM, "red bean bun", 10), // 10 ÷ 5 = 2.0
      sale(TUE_17_NOV, THREE_PM, "red bean bun", 15), // 15 ÷ 5 = 3.0 (the other Sell-out day is not a usual day)
    ];

    const found = findSubstitutions({
      receipts,
      sellOuts: kayaSoldOutOn(TUE_10_NOV, TUE_17_NOV),
      categories,
      closeMinute: CLOSE,
      minDays: 2,
    });

    // averageRatio = (2.0 + 3.0) ÷ 2 = 2.5
    expect(found).toEqual([{ from: "kaya roll", to: "red bean bun", days: 2, sellOutDays: 2, averageRatio: 2.5 }]);
  });

  test("a usual day when the other product did not sell in the window counts as 0 in the mean", () => {
    const receipts = [
      sale(TUE_27_OCT, THREE_PM, "baguette", 3), // shop open, no red bean bun that afternoon: 0
      sale(TUE_3_NOV, THREE_PM, "red bean bun", 10), // usual = (0 + 10) ÷ 2 = 5
      sale(TUE_10_NOV, THREE_PM, "red bean bun", 10), // 10 ÷ 5 = 2.0
    ];

    const found = findSubstitutions({ receipts, sellOuts: kayaSoldOutOn(TUE_10_NOV), categories, closeMinute: CLOSE, minDays: 1 });

    expect(found).toEqual([{ from: "kaya roll", to: "red bean bun", days: 1, sellOutDays: 1, averageRatio: 2 }]);
  });

  test("a Sell-out day with no usual day of the same weekday to compare with is skipped", () => {
    const receipts = [
      sale(WED_4_NOV, THREE_PM, "red bean bun", 1), // the only other day is a Wednesday
      sale(TUE_10_NOV, THREE_PM, "red bean bun", 10),
    ];

    const found = findSubstitutions({ receipts, sellOuts: kayaSoldOutOn(TUE_10_NOV), categories, closeMinute: CLOSE, minDays: 1 });

    expect(found).toEqual([]);
  });

  test("a Sell-out day is skipped when the other product usually sells nothing in that window", () => {
    const receipts = [
      sale(TUE_3_NOV, THREE_PM, "baguette", 3), // shop open, no red bean bun: usual = 0
      sale(TUE_10_NOV, THREE_PM, "red bean bun", 10), // 10 ÷ 0 is not a ratio
    ];

    const found = findSubstitutions({ receipts, sellOuts: kayaSoldOutOn(TUE_10_NOV), categories, closeMinute: CLOSE, minDays: 1 });

    expect(found).toEqual([]);
  });

  test("a Sell-out day counts only when the ratio is above minRatio", () => {
    const input = {
      receipts: [
        sale(TUE_27_OCT, THREE_PM, "red bean bun", 10), // usual afternoon: 10
        sale(TUE_3_NOV, THREE_PM, "red bean bun", 15), // 1.5
        sale(TUE_10_NOV, THREE_PM, "red bean bun", 20), // 2.0
        sale(TUE_17_NOV, THREE_PM, "red bean bun", 13), // 1.3: not above 1.3, does not count
        sale(TUE_24_NOV, THREE_PM, "red bean bun", 16), // 1.6
      ],
      sellOuts: kayaSoldOutOn(TUE_3_NOV, TUE_10_NOV, TUE_17_NOV, TUE_24_NOV),
      categories,
      closeMinute: CLOSE,
    };

    // default 1.3: 3 of the 4 Sell-out days count; averageRatio = (1.5 + 2.0 + 1.6) ÷ 3 = 5.1 ÷ 3 = 1.7
    const found = findSubstitutions(input);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ from: "kaya roll", to: "red bean bun", days: 3, sellOutDays: 4 });
    expect(found[0]?.averageRatio).toBeCloseTo(1.7, 10);

    // minRatio 1.2: all 4 count; averageRatio = (1.5 + 2.0 + 1.3 + 1.6) ÷ 4 = 6.4 ÷ 4 = 1.6
    const lenient = findSubstitutions({ ...input, minRatio: 1.2 });
    expect(lenient).toHaveLength(1);
    expect(lenient[0]).toMatchObject({ days: 4, sellOutDays: 4 });
    expect(lenient[0]?.averageRatio).toBeCloseTo(1.6, 10);
  });

  test("the most repeated Substitution comes first, then the larger average ratio", () => {
    const afternoon = (date: string, redBean: number, pandan: number, coconut: number) => [
      sale(date, THREE_PM, "red bean bun", redBean),
      sale(date, THREE_PM, "pandan bun", pandan),
      sale(date, THREE_PM, "coconut bun", coconut),
    ];
    const receipts = [
      ...afternoon(TUE_27_OCT, 10, 10, 10), // usual afternoon: 10 each
      ...afternoon(TUE_3_NOV, 15, 20, 14), // 1.5, 2.0, 1.4
      ...afternoon(TUE_10_NOV, 15, 20, 14), // 1.5, 2.0, 1.4
      ...afternoon(TUE_17_NOV, 15, 20, 14), // 1.5, 2.0, 1.4
      ...afternoon(TUE_24_NOV, 10, 10, 14), // 1.0 (no), 1.0 (no), 1.4
    ];

    const found = findSubstitutions({
      receipts,
      sellOuts: kayaSoldOutOn(TUE_3_NOV, TUE_10_NOV, TUE_17_NOV, TUE_24_NOV),
      categories,
      closeMinute: CLOSE,
    });

    // coconut bun: 4 days at 1.4; pandan bun: 3 days at 2.0; red bean bun: 3 days at 1.5
    expect(found.map((s) => [s.to, s.days])).toEqual([
      ["coconut bun", 4],
      ["pandan bun", 3],
      ["red bean bun", 3],
    ]);
    expect(found[0]?.averageRatio).toBeCloseTo(1.4, 10);
    expect(found[1]?.averageRatio).toBeCloseTo(2, 10);
    expect(found[2]?.averageRatio).toBeCloseTo(1.5, 10);
  });

  test("a Sell-out listed twice for one day is one day, taken from its earliest minute", () => {
    const receipts = [
      sale(TUE_3_NOV, THREE_PM, "red bean bun", 5), // usual in (14:00, 18:00]: 5
      sale(TUE_10_NOV, THREE_PM, "red bean bun", 10), // 10 ÷ 5 = 2.0
    ];
    const sellOuts: SellOut[] = [
      { date: TUE_10_NOV, product: "kaya roll", minute: TWO_PM },
      { date: TUE_10_NOV, product: "kaya roll", minute: 960 }, // from 16:00 the window would be empty
    ];

    const found = findSubstitutions({ receipts, sellOuts, categories, closeMinute: CLOSE, minDays: 1 });

    expect(found).toEqual([{ from: "kaya roll", to: "red bean bun", days: 1, sellOutDays: 1, averageRatio: 2 }]);
    expect(findSubstitutions({ receipts, sellOuts, categories, closeMinute: CLOSE, minDays: 2 })).toEqual([]);
  });
});
