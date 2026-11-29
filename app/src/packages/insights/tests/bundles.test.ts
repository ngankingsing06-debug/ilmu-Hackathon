import { describe, expect, test } from "vitest";
import { findBundles, type Receipt } from "../index.js";

let nextId = 1;
/** One Sales Receipt with one unit of each named product. */
function receipt(...products: string[]): Receipt {
  return {
    id: `r${nextId++}`,
    date: "2026-11-03",
    minute: 600,
    lines: products.map((product) => ({ product, quantity: 1 })),
  };
}

/**
 * Ten Sales Receipts.
 *
 *   receipts containing each product:
 *     baguette       5  (r1 r2 r3 r4 r9)
 *     garlic butter  3  (r1 r2 r3)
 *     coffee         5  (r5 r6 r7 r8 r9)
 *     donut          3  (r5 r6 r10)
 *     kaya roll      1  (r10)
 *
 *   pairs bought together:
 *     baguette + garlic butter  3  (r1 r2 r3)
 *     coffee + donut            2  (r5 r6)
 *     baguette + coffee         1  (r9)
 *     donut + kaya roll         1  (r10)
 */
function tenReceipts(): Receipt[] {
  return [
    receipt("baguette", "garlic butter"),
    receipt("garlic butter", "baguette"),
    receipt("baguette", "garlic butter"),
    // two lines of the same product are still one receipt containing baguette
    { id: "r-two-lines", date: "2026-11-03", minute: 610, lines: [{ product: "baguette", quantity: 1 }, { product: "baguette", quantity: 2 }] },
    receipt("coffee", "donut"),
    receipt("donut", "coffee"),
    receipt("coffee"),
    receipt("coffee"),
    receipt("coffee", "baguette"),
    receipt("kaya roll", "donut"),
  ];
}

describe("bundles (proposal 7 ⑥)", () => {
  test("support, both confidences and lift match the hand-computed basket set", () => {
    const bundles = findBundles({ receipts: tenReceipts() });

    // donut + kaya roll:         support 1/10 = 0.1; donut→kaya 1/3 = 0.3333; kaya→donut 1/1 = 1;
    //                            lift 0.1 ÷ (0.3 × 0.1) = 3.3333
    // baguette + garlic butter:  support 3/10 = 0.3; baguette→butter 3/5 = 0.6; butter→baguette 3/3 = 1;
    //                            lift 0.3 ÷ (0.5 × 0.3) = 2
    // coffee + donut:            lift 0.2 ÷ (0.5 × 0.3) = 1.3333, below 1.5: left out
    // baguette + coffee:         lift 0.1 ÷ (0.5 × 0.5) = 0.4, below 1.5: left out
    expect(bundles).toHaveLength(2);
    const [first, second] = bundles;

    expect(first).toMatchObject({ a: "donut", b: "kaya roll", count: 1 });
    expect(first?.support).toBeCloseTo(0.1, 10);
    expect(first?.confidenceAB).toBeCloseTo(0.3333333333, 9);
    expect(first?.confidenceBA).toBeCloseTo(1, 10);
    expect(first?.lift).toBeCloseTo(3.3333333333, 9);

    expect(second).toMatchObject({ a: "baguette", b: "garlic butter", count: 3 });
    expect(second?.support).toBeCloseTo(0.3, 10);
    expect(second?.confidenceAB).toBeCloseTo(0.6, 10);
    expect(second?.confidenceBA).toBeCloseTo(1, 10);
    expect(second?.lift).toBeCloseTo(2, 10);
  });

  test("a pair below minSupport is left out", () => {
    // donut + kaya roll has support 1/10 = 0.1, below 0.2; baguette + garlic butter has 0.3
    const bundles = findBundles({ receipts: tenReceipts(), minSupport: 0.2 });

    expect(bundles.map((bundle) => [bundle.a, bundle.b])).toEqual([["baguette", "garlic butter"]]);
  });

  test("a pair below minLift is left out, and comes back when minLift is lowered", () => {
    // coffee + donut: lift 0.2 ÷ (0.5 × 0.3) = 1.3333
    const pairs = (minLift?: number) => findBundles({ receipts: tenReceipts(), minLift }).map((bundle) => [bundle.a, bundle.b]);

    expect(pairs()).not.toContainEqual(["coffee", "donut"]);
    expect(pairs(1.3)).toEqual([
      ["donut", "kaya roll"],
      ["baguette", "garlic butter"],
      ["coffee", "donut"],
    ]);
  });

  test("a pair exactly at minSupport and minLift is kept", () => {
    // baguette + garlic butter: support exactly 3/10 = 0.3, lift exactly (3 × 10) ÷ (5 × 3) = 2
    const bundles = findBundles({ receipts: tenReceipts(), minSupport: 0.3, minLift: 2 });

    expect(bundles.map((bundle) => [bundle.a, bundle.b])).toEqual([["baguette", "garlic butter"]]);
  });

  test("top limits the list to the strongest pairs", () => {
    const bundles = findBundles({ receipts: tenReceipts(), top: 1 });

    expect(bundles.map((bundle) => [bundle.a, bundle.b])).toEqual([["donut", "kaya roll"]]);
  });

  test("without top, at most 5 pairs are returned", () => {
    // 6 receipts, each a different pair bought once and nothing else:
    // every pair has support 1/6 = 0.1667 and lift (1/6) ÷ (1/6 × 1/6) = 6
    const receipts = [
      receipt("a1", "a2"),
      receipt("b1", "b2"),
      receipt("c1", "c2"),
      receipt("d1", "d2"),
      receipt("e1", "e2"),
      receipt("f1", "f2"),
    ];

    expect(findBundles({ receipts })).toHaveLength(5);
    expect(findBundles({ receipts, top: 6 })).toHaveLength(6);
  });

  test("pairs with the same lift are ordered by how often they were bought together", () => {
    // 8 receipts.
    //   apple pie 1, bun 4, together 1:       lift (1/8) ÷ (1/8 × 4/8) = 2
    //   curry puff 2, donut 4, together 2:    lift (2/8) ÷ (2/8 × 4/8) = 2
    const receipts = [
      receipt("apple pie", "bun"),
      receipt("bun"),
      receipt("bun"),
      receipt("bun"),
      receipt("curry puff", "donut"),
      receipt("curry puff", "donut"),
      receipt("donut"),
      receipt("donut"),
    ];

    const bundles = findBundles({ receipts });

    expect(bundles.map((bundle) => [bundle.a, bundle.b, bundle.count, bundle.lift])).toEqual([
      ["curry puff", "donut", 2, 2],
      ["apple pie", "bun", 1, 2],
    ]);
  });

  test("a line with quantity 0 does not put the product on the receipt", () => {
    // 4 receipts. Only the first really contains both: tart 1, scone 1, together 1:
    // support 1/4 = 0.25, lift (1/4) ÷ (1/4 × 1/4) = 4. The voided scone line on the second
    // receipt must not make it scone 2 / together 2.
    const receipts: Receipt[] = [
      receipt("scone", "tart"),
      { id: "void", date: "2026-11-03", minute: 620, lines: [{ product: "muffin", quantity: 1 }, { product: "scone", quantity: 0 }] },
      receipt("muffin"),
      receipt("muffin"),
    ];

    const bundles = findBundles({ receipts });

    expect(bundles).toEqual([{ a: "scone", b: "tart", count: 1, support: 0.25, confidenceAB: 1, confidenceBA: 1, lift: 4 }]);
  });

  test("no Sales Receipts gives no bundles", () => {
    expect(findBundles({ receipts: [] })).toEqual([]);
  });
});
