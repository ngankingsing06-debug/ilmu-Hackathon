import type { Bundle, Receipt } from "../index.js";

export function bundlesIn(input: { receipts: Receipt[]; minSupport?: number; minLift?: number; top?: number }): Bundle[] {
  const { receipts, minSupport = 0.02, minLift = 1.5, top = 5 } = input;
  const total = receipts.length;

  /** Receipts containing each product. */
  const containing = new Map<string, number>();
  /** Receipts containing both products of a pair, keyed by [a, b] with a < b. */
  const together = new Map<string, { a: string; b: string; count: number }>();

  for (const receipt of receipts) {
    const products = [...new Set(receipt.lines.filter((line) => line.quantity > 0).map((line) => line.product))].sort();
    for (const product of products) containing.set(product, (containing.get(product) ?? 0) + 1);
    for (const [i, a] of products.entries()) {
      for (const b of products.slice(i + 1)) {
        const key = JSON.stringify([a, b]);
        const pair = together.get(key) ?? { a, b, count: 0 };
        pair.count += 1;
        together.set(key, pair);
      }
    }
  }

  const bundles: Bundle[] = [];
  for (const { a, b, count } of together.values()) {
    const withA = containing.get(a) ?? 0;
    const withB = containing.get(b) ?? 0;
    bundles.push({
      a,
      b,
      count,
      support: count / total,
      confidenceAB: count / withA,
      confidenceBA: count / withB,
      // support ÷ (support(a) × support(b)), with the three divisions by `total` cancelled
      lift: (count * total) / (withA * withB),
    });
  }

  return bundles
    .filter((bundle) => bundle.support >= minSupport && bundle.lift >= minLift)
    .sort((x, y) => y.lift - x.lift || y.count - x.count)
    .slice(0, top);
}
