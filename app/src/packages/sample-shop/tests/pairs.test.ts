// Ticket real-shop/10 against ticket 17's ground truth: the named checks `pair.*` turned into tests. The
// baskets are read from the written receipt files the way the import's basket view gives them (ticket 09):
// refunds named against a receipt taken off it, refund-only receipts dropped, trade receipts (marked, or
// more than 15 products) apart, and lines at RM 0.00 (the parts under a POS bundle line) left out.
import { describe, expect, test } from "vitest";
import { findPairRules, wilsonLowerBound, type PairMining, type PairRule } from "../../insights/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../index.js";
import { basketsOf, productNames } from "./baskets.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
const truth = (id: string) => (JSON.parse(shop.files["ground-truth.json"]!).items as { id: string; planted: any; observed: any }[]).find((i) => i.id === id)!;
const baskets = basketsOf(shop);
const lastDay = baskets.reduce((d, r) => (r.date > d ? r.date : d), "");
const asOf = new Date(Date.parse(`${lastDay}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const started = performance.now();
const mined = findPairRules({ receipts: baskets, asOf });
const miningMs = performance.now() - started;

const shown = (segment: PairMining["home"]) => [...segment.rules, ...segment.earlySigns];
const find = (list: PairRule[], from: string, to: string) => list.find((r) => r.from === from && r.to === to);
const pairShown = (list: PairRule[], a: string, b: string) => list.some((r) => (r.from === a && r.to === b) || (r.from === b && r.to === a));

describe("ticket 10 on the sample shop's ground truth", () => {
  test("mining 26 months of receipts takes a few seconds at most", () => {
    console.log(`mining ${baskets.length} receipts: ${Math.round(miningMs)} ms; home ${mined.home.items} items, ${mined.home.tested} pairs tested, ${mined.home.rules.length} rules, ${mined.home.earlySigns.length} early signs; trade ${mined.trade.rules.length} rules`);
    expect(miningMs).toBeLessThan(10_000);
    expect(mined.home.receipts + mined.trade.receipts).toBe(baskets.length);
  });

  test("pair.tin-board-8in: 8-inch tin → 8-inch board is a rule, in the top 3 by Wilson lower bound minus base rate", () => {
    const { a, b } = truth("pair.tin-board-8in").planted;
    const rule = find(mined.home.rules, a.product, b.product);
    expect(rule).toBeDefined();
    expect(mined.home.rules.indexOf(rule!)).toBeLessThan(3);
    // The ground truth counts the receipt as rung up; a few tins or boards came back later (refunds, ticket 09).
    const planted = truth("pair.tin-board-8in").observed.both;
    expect(rule!.both).toBeLessThanOrEqual(planted);
    expect(rule!.both).toBeGreaterThan(planted - 10);
  });

  test("pair.piping-bags-nozzle: found in both directions", () => {
    const { a, b } = truth("pair.piping-bags-nozzle").planted;
    expect(find(mined.home.rules, a.product, b.product)).toBeDefined();
    expect(find(mined.home.rules, b.product, a.product)).toBeDefined();
  });

  test("pair.tart-mould-jam-cny: not an all-year rule; inside the CNY windows alone it is found", () => {
    const { a, b, cnyWindows } = truth("pair.tart-mould-jam-cny").planted as { a: { product: string }; b: { product: string }; cnyWindows: { from: string; to: string }[] };
    expect(pairShown(mined.home.rules, a.product, b.product)).toBe(false);
    const inCny = baskets.filter((r) => cnyWindows.some((w) => r.date >= w.from && r.date <= w.to));
    const season = findPairRules({ receipts: inCny, asOf });
    expect(find(shown(season.home), a.product, b.product)).toBeDefined();
  });

  test("pair.lotus-cookie-jar-festival-only: not shown; tested alone, pooled Fisher would show them, the strata do not", () => {
    const { a, b } = truth("pair.lotus-cookie-jar-festival-only").planted;
    expect(pairShown(shown(mined.home), a.product, b.product)).toBe(false);
    // The two items alone (a family of one test): every other product renamed to a one-off, so baskets keep their size.
    const alone = baskets.filter((r) => !r.trade).map((r) => ({ ...r, products: r.products.map((p, k) => (p === a.product || p === b.product ? p : `${r.id}.${k}`)) }));
    expect(pairShown(shown(findPairRules({ receipts: alone, asOf }).home), a.product, b.product)).toBe(false);
    const pooled = findPairRules({ receipts: alone, asOf, stratify: false });
    expect(find(shown(pooled.home), a.product, b.product)?.p).toBeLessThan(0.05);
  });

  test("pair.butter-sugar-base-rate: butter and caster sugar are not at the top of any list", () => {
    const { a, b } = truth("pair.butter-sugar-base-rate").planted;
    for (const list of [mined.home.rules, mined.home.earlySigns]) {
      expect(list.slice(0, 10).filter((r) => [a.product, b.product].includes(r.from) && [a.product, b.product].includes(r.to))).toEqual([]);
    }
    expect(pairShown(shown(mined.home), a.product, b.product)).toBe(false);
  });

  test("pair.rare-vs-solid: 2 of 2 ranks below 40 of 60, and only 40 of 60 is shown", () => {
    const { rare, solid } = truth("pair.rare-vs-solid").observed;
    expect([rare.both, rare.a, solid.both, solid.a]).toEqual([2, 2, 40, 60]);
    const { rare: r, solid: s } = truth("pair.rare-vs-solid").planted;
    expect(wilsonLowerBound(2, 2) - rare.baseRateB).toBeLessThan(wilsonLowerBound(40, 60) - solid.baseRateB);
    expect(pairShown(shown(mined.home), r.a.product, r.b.product)).toBe(false);
    const fondant = find(shown(mined.home), s.a.product, s.b.product);
    expect(fondant).toMatchObject({ both: 40, withFrom: 60 });
  });

  test("pair.trade-only: shortening → bread improver is a trade rule, not a home-baker one", () => {
    const { a, b } = truth("pair.trade-only").planted;
    expect(pairShown(shown(mined.home), a.product, b.product)).toBe(false);
    expect(find(mined.trade.rules, a.product, b.product)).toBeDefined();
  });

  test("pair.bundle-code: the POS bundle's parts (RM 0.00 lines) are not a discovery", () => {
    const { bundle, parts } = truth("pair.bundle-code").planted as { bundle: { product: string }; parts: { product: string }[] };
    expect(truth("pair.bundle-code").observed.withBothParts).toBeGreaterThan(5);
    const names = [bundle.product, ...parts.map((p) => p.product)];
    const all = [...shown(mined.home), ...shown(mined.trade)];
    expect(all.filter((r) => names.includes(r.from) && names.includes(r.to))).toEqual([]);
  });

  test("pair.early-sign: matcha → white compound chocolate, only in the last 4 weeks, is an early sign, not a rule", () => {
    const { a, b, from } = truth("pair.early-sign").planted;
    expect(from >= mined.recentFrom).toBe(true);
    expect(pairShown(mined.home.rules, a.product, b.product)).toBe(false);
    expect(find(mined.home.earlySigns, a.product, b.product)).toMatchObject({ status: "early-sign", sign: "new" });
  });

  test("pair.chance-pairs: of the 200 pairs nothing links, the share shown stays within the 10% false-discovery rate", () => {
    const pairs: [string, string][] = truth("pair.chance-pairs").planted.pairs;
    const nameOf = productNames(shop);
    const falseShown = pairs.filter(([x, y]) => pairShown(shown(mined.home), nameOf.get(x)!, nameOf.get(y)!));
    expect(falseShown.length / pairs.length).toBeLessThanOrEqual(0.1);
  });
});
