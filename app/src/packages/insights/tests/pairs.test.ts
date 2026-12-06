// Ticket real-shop/10: pairs customers buy together (spec "Product association mining"). Every expected
// number below is worked by hand from the receipts the test builds, not recomputed the way the code does.
import { describe, expect, test } from "vitest";
import { findPairRules, wilsonLowerBound, type BasketReceipt } from "../index.js";

let filler = 0;
/**
 * `count` receipts on `date`, each with the given products, made up to 3 products with one-off products
 * (each on one receipt, so never tested). Every receipt then has the same basket size: one stratum per week.
 */
function receipts(date: string, count: number, ...products: string[]): BasketReceipt[] {
  return Array.from({ length: count }, () => {
    const id = `r${++filler}`;
    return { id, date, products: [...products, ...Array.from({ length: Math.max(0, 3 - products.length) }, (_, k) => `one-off ${id}.${k}`)] };
  });
}

describe("Wilson lower bound (95%)", () => {
  test("2 of 2 is 0.342 and 40 of 60 is 0.541: 2 of 2 ranks below 40 of 60", () => {
    // Wilson score interval, z = 1.96 (worked by hand; 2/2 matches the published 0.3424).
    expect(wilsonLowerBound(2, 2)).toBeCloseTo(0.3424, 3);
    expect(wilsonLowerBound(40, 60)).toBeCloseTo(0.5406, 3);
    expect(wilsonLowerBound(0, 10)).toBe(0);
  });
});

describe("the Mantel-Haenszel test by week", () => {
  // Small counts → the exact conditional form. Week of Mon 2 Nov: 10 receipts, A on 5, B on 5, both on 4.
  // Week of Mon 9 Nov: 10 receipts, A on 2, B on 6, both on 2. Week of Mon 26 Oct: 20 receipts with neither.
  // Week 1's count is hypergeometric: P(0..5) = 1, 25, 100, 100, 25, 1 (/252). Week 2's: P(0..2) = 28, 112, 70 (/210).
  // P(sum ≥ 6) = P(4,2) + P(5,1) + P(5,2) = (25·70 + 1·112 + 1·70) / (252·210) = 1932/52920 = 0.036508
  const twoWeeks = [
    ...receipts("2026-10-26", 20),
    ...receipts("2026-11-02", 4, "A", "B"), ...receipts("2026-11-03", 1, "A"), ...receipts("2026-11-04", 1, "B"), ...receipts("2026-11-05", 4),
    ...receipts("2026-11-09", 2, "A", "B"), ...receipts("2026-11-10", 4, "B"), ...receipts("2026-11-11", 4),
  ];

  test("small counts: the exact conditional p, with confidence, base rate, Wilson score and lift of each direction", () => {
    const mined = findPairRules({ receipts: twoWeeks, asOf: "2026-11-16" });
    expect(mined.home.tested).toBe(1);
    const all = [...mined.home.rules, ...mined.home.earlySigns];
    const ab = all.find((r) => r.from === "A" && r.to === "B")!;
    expect(ab.p).toBeCloseTo(1932 / 52920, 6);
    expect(ab).toMatchObject({ both: 6, withFrom: 7, withTo: 11, receipts: 40 });
    expect(ab.confidence).toBeCloseTo(6 / 7, 6);
    expect(ab.baseRate).toBeCloseTo(11 / 40, 6);
    expect(ab.lift).toBeCloseTo((6 * 40) / (7 * 11), 6);
    expect(ab.score).toBeCloseTo(0.4869 - 11 / 40, 3); // Wilson lower bound of 6 of 7 = 0.4869
    const ba = all.find((r) => r.from === "B" && r.to === "A")!;
    expect(ba.confidence).toBeCloseTo(6 / 11, 6);
    expect(ba.score).toBeCloseTo(0.2800 - 7 / 40, 3); // Wilson lower bound of 6 of 11 = 0.2800
  });

  test("larger counts: the closed form with continuity correction", () => {
    // Week 1: 100 receipts, A 50, B 50, both 30: E = 25, V = 50·50·50·50 / (100²·99) = 6.313131
    // Week 2: 100 receipts, A 20, B 60, both 20: E = 12, V = 20·80·60·40 / (100²·99) = 3.878788
    // z = (50 − 37 − 0.5) / √10.191919 = 3.915453 → p = 1 − Φ(z) = 4.5117e-5 (Python: 0.5·erfc(z/√2))
    const big = [
      ...receipts("2026-11-02", 30, "A", "B"), ...receipts("2026-11-03", 20, "A"), ...receipts("2026-11-04", 20, "B"), ...receipts("2026-11-05", 30),
      ...receipts("2026-11-09", 20, "A", "B"), ...receipts("2026-11-10", 40, "B"), ...receipts("2026-11-11", 40),
    ];
    const ab = findPairRules({ receipts: big, asOf: "2026-11-16" }).home.earlySigns.find((r) => r.from === "A" && r.to === "B")!;
    expect(ab.p / 4.511729e-5).toBeCloseTo(1, 4);
  });

  test("a pair with a single week gets Fisher's exact test", () => {
    // 12 receipts, A on 6, B on 6, both on 5: P(X ≥ 5) = (C(6,5)·C(6,1) + C(6,6)·C(6,0)) / C(12,6) = 37/924 = 0.040043
    const oneWeek = [...receipts("2026-10-26", 20), ...receipts("2026-11-02", 5, "A", "B"), ...receipts("2026-11-03", 1, "A"), ...receipts("2026-11-04", 1, "B"), ...receipts("2026-11-05", 5)];
    const mined = findPairRules({ receipts: oneWeek, asOf: "2026-11-09" });
    const ab = [...mined.home.rules, ...mined.home.earlySigns].find((r) => r.from === "A" && r.to === "B")!;
    expect(ab.p).toBeCloseTo(37 / 924, 6);
  });

  test("two items that only rise together in a festival week are not a pair; pooled into one week they would be", () => {
    // Festival week: 20 receipts, A on 10, B on 10, both on 5 (exactly what chance gives: E = 5).
    // Ordinary week: 100 receipts, A on 5, B on 5, never together (E = 0.25).
    // Stratified: Σa = 5 < ΣE = 5.25 → nothing. Pooled: 120 receipts, A 15, B 15, both 5 against E = 1.875 → a pair.
    const festival = [...receipts("2026-01-26", 5, "A", "B"), ...receipts("2026-01-27", 5, "A"), ...receipts("2026-01-28", 5, "B"), ...receipts("2026-01-29", 5)];
    const ordinary = (date: string) => [...receipts(date, 5, "A"), ...receipts(date, 5, "B"), ...receipts(date, 90)];
    const byWeek = findPairRules({ receipts: [...festival, ...ordinary("2026-02-02")], asOf: "2026-02-09" });
    expect([...byWeek.home.rules, ...byWeek.home.earlySigns]).toEqual([]);
    const pooled = findPairRules({ receipts: [...festival, ...ordinary("2026-01-30")], asOf: "2026-02-02" });
    expect([...pooled.home.rules, ...pooled.home.earlySigns].map((r) => `${r.from}→${r.to}`).sort()).toEqual(["A→B", "B→A"]);
  });
  test("big baskets are not compared with one-product receipts: strata are week × basket size", () => {
    // One week. 40 receipts of 4 products: A on 20, B on 20, both on 10 (what chance gives among them: E = 10).
    // 60 receipts of one product (neither A nor B). Mixed in one table: E = 20·20/100 = 4 against 10 → a "pair".
    let k = 0;
    const big = (...named: string[]) => ({ id: `big${++k}`, date: "2026-11-02", products: [...named, ...Array.from({ length: 4 - named.length }, (_, i) => `x${k}.${i}`)] });
    const week = [
      ...Array.from({ length: 10 }, () => big("A", "B")), ...Array.from({ length: 10 }, () => big("A")),
      ...Array.from({ length: 10 }, () => big("B")), ...Array.from({ length: 10 }, () => big()),
      ...Array.from({ length: 60 }, (_, i) => ({ id: `single${i}`, date: "2026-11-03", products: [`single ${i}`] })),
    ];
    expect([...findPairRules({ receipts: week, asOf: "2026-11-09" }).home.earlySigns]).toEqual([]);
    expect(findPairRules({ receipts: week, asOf: "2026-11-09", stratify: false }).home.earlySigns.length).toBe(2);
  });
});

describe("rule or early sign: the last 4 weeks decide (spec \"Stability check\")", () => {
  // asOf Mon 7 Dec 2026 → the last 4 weeks start Mon 9 Nov. Earlier: 6 weeks from Mon 28 Sep.
  const asOf = "2026-12-07";
  const earlierWeeks = ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02"];
  const recentWeeks = ["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"];
  /** One week: `together` receipts with A and B, 2 with A only, 2 with B only, 10 with neither. */
  const week = (monday: string, together: number) => [
    ...receipts(monday, together, "A", "B"), ...receipts(monday, 2, "A"), ...receipts(monday, 2, "B"), ...receipts(monday, 10),
  ];
  const pairOf = (mined: ReturnType<typeof findPairRules>) => [...mined.home.rules, ...mined.home.earlySigns].filter((r) => r.from === "A");

  test("found before and holding in the last 4 weeks (≥ 3 receipts with both, lift > 1): a rule", () => {
    const mined = findPairRules({ receipts: [...earlierWeeks.map((w) => week(w, 3)), ...recentWeeks.map((w) => week(w, 1))].flat(), asOf });
    expect(pairOf(mined)).toMatchObject([{ status: "rule", sign: null, recent: { both: 4 } }]);
  });

  test("found before, but only 2 receipts with both in the last 4 weeks: an early sign that faded", () => {
    const mined = findPairRules({ receipts: [...earlierWeeks.map((w) => week(w, 3)), ...recentWeeks.map((w, i) => week(w, i < 2 ? 1 : 0))].flat(), asOf });
    expect(pairOf(mined)).toMatchObject([{ status: "early-sign", sign: "faded", recent: { both: 2 } }]);
  });

  test("seen only in the last 4 weeks: a new early sign, not a rule", () => {
    const mined = findPairRules({ receipts: [...earlierWeeks.map((w) => week(w, 0)), ...recentWeeks.map((w) => week(w, 3))].flat(), asOf });
    expect(pairOf(mined)).toMatchObject([{ status: "early-sign", sign: "new", recent: { both: 12 } }]);
  });
});

describe("what is mined apart or left out", () => {
  const asOf = "2026-12-07";
  const weeks = ["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"];

  test("trade receipts are mined apart: a pair only wholesale buyers make is a trade rule, not a home rule", () => {
    const home = weeks.flatMap((w) => [...receipts(w, 2, "A"), ...receipts(w, 2, "B"), ...receipts(w, 10)]);
    const trade = weeks.flatMap((w) => receipts(w, 3, "A", "B", "C").map((r) => ({ ...r, trade: true })));
    const tradeFillers = weeks.flatMap((w) => receipts(w, 3, "C").map((r) => ({ ...r, trade: true })));
    const mined = findPairRules({ receipts: [...home, ...trade, ...tradeFillers], asOf });
    expect([...mined.home.rules, ...mined.home.earlySigns]).toEqual([]);
    expect(mined.trade.rules.map((r) => `${r.from}→${r.to}`)).toContain("A→B");
    expect(mined.home.receipts).toBe(home.length);
    expect(mined.trade.receipts).toBe(trade.length + tradeFillers.length);
  });

  test("a published set cannot prove itself: receipts with its POS key are left out of its pair's test", () => {
    // Before publishing, A and B were independent; then 3 receipts a week rang up the set (key + A + B).
    const before = weeks.flatMap((w) => [...receipts(w, 1, "A", "B"), ...receipts(w, 4, "A"), ...receipts(w, 4, "B"), ...receipts(w, 16)]);
    const withSet = weeks.flatMap((w) => receipts(w, 3, "SET A+B", "A", "B"));
    const found = findPairRules({ receipts: [...before, ...withSet], asOf });
    expect(found.home.rules.map((r) => `${r.from}→${r.to}`)).toContain("A→B");
    const rechecked = findPairRules({ receipts: [...before, ...withSet], asOf, published: [{ a: "A", b: "B", key: "SET A+B" }] });
    expect([...rechecked.home.rules, ...rechecked.home.earlySigns].filter((r) => r.from === "A" && r.to === "B")).toEqual([]);
  });
});

describe("Benjamini-Hochberg at 10% over every pair tested", () => {
  // Three weeks, one pair in each: 12 receipts, the pair's two items on 6 each, together on 5 → Fisher p = 37/924 = 0.040.
  // Six items tested → 15 pairs in the family. Step-up: the 3rd smallest p must be ≤ 3/15 · 10% = 0.020; 0.040 is not.
  const week = (monday: string, a: string, b: string) => [
    ...receipts(monday, 5, a, b), ...receipts(monday, 1, a), ...receipts(monday, 1, b), ...receipts(monday, 5),
  ];
  const three = [...week("2026-11-09", "A", "B"), ...week("2026-11-16", "C", "D"), ...week("2026-11-23", "E", "F")];

  test("three pairs at p = 0.040 among 15 tested are not shown; each alone (a family of 1) would be", () => {
    const mined = findPairRules({ receipts: three, asOf: "2026-11-30" });
    expect(mined.home.tested).toBe(15);
    expect([...mined.home.rules, ...mined.home.earlySigns]).toEqual([]);
    const alone = findPairRules({ receipts: [...week("2026-11-09", "A", "B"), ...receipts("2026-11-02", 20)], asOf: "2026-11-30" });
    expect(alone.home.tested).toBe(1);
    expect(alone.home.earlySigns.map((r) => [r.from, r.to, r.p.toFixed(3)])).toEqual([["A", "B", "0.040"], ["B", "A", "0.040"]]);
  });
});
